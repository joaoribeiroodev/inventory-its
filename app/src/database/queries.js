// Funções de acesso ao banco local. Nada de SQL espalhado pelas
// telas — tudo passa por aqui.
//
// Fase 1 da reformulação do app mobile (ver
// docs/construcao_app_mobile.md): reescrito pro schema novo
// (departamentos/itens/operacoes/fotos_pendentes/sync_state — ver
// db.js).
//
// Fase 2 (§8): o token deixou de ficar na tabela "config" simples e
// passou pro armazenamento seguro do sistema (expo-secure-store) —
// Keychain no iOS, Keystore no Android.
import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import * as SecureStore from 'expo-secure-store';
import { getDb } from './db';

const CHAVE_TOKEN_SEGURO = 'auth_token';

// ---------- config (chave/valor) ----------

export async function getConfig(chave) {
    const db = await getDb();
    const linha = await db.getFirstAsync('SELECT valor FROM config WHERE chave = ?', [chave]);
    return linha?.valor ?? null;
}

export async function setConfig(chave, valor) {
    const db = await getDb();
    await db.runAsync(
        'INSERT INTO config (chave, valor) VALUES (?, ?) ON CONFLICT(chave) DO UPDATE SET valor = excluded.valor',
        [chave, valor]
    );
}

export async function getServerUrl() {
    const salvo = await getConfig('server_url');
    if (salvo) return salvo;
    // Endereço padrão que vem com o build do app (ver app.json -> extra.defaultServerUrl)
    return Constants.expoConfig?.extra?.defaultServerUrl ?? 'http://localhost:3001';
}

export async function getToken() {
    return SecureStore.getItemAsync(CHAVE_TOKEN_SEGURO);
}

export async function getUsuarioAtual() {
    const nome = await getConfig('usuario_nome');
    const papel = await getConfig('usuario_papel');
    // Achado do usuário 08/12/2026: faltava persistir o terminal do
    // usuário — a tela de cadastro de item (ItemFormScreen.js) precisa
    // disso pra travar/preencher o campo terminal quando o papel é
    // "operador" (ver backend/src/utils/escopoAcesso.js#podeOperarTerminal,
    // que já trava isso no servidor; aqui é só reflexo na UI).
    const terminal = await getConfig('usuario_terminal');
    const departamentosJson = await getConfig('usuario_departamentos');
    if (!nome) return null;
    return {
        nome,
        papel,
        terminal: terminal || null,
        // ids dos departamentos que o usuário enxerga (vazio = visão
        // global — ver backend/src/utils/escopoAcesso.js#temVisaoGlobal)
        departamentos: departamentosJson ? JSON.parse(departamentosJson) : [],
    };
}

export async function salvarSessao({ token, usuario }) {
    await SecureStore.setItemAsync(CHAVE_TOKEN_SEGURO, token);
    await setConfig('usuario_id', String(usuario.id));
    await setConfig('usuario_nome', usuario.nome);
    await setConfig('usuario_papel', usuario.papel);
    await setConfig('usuario_terminal', usuario.terminal ?? '');
    await setConfig('usuario_departamentos', JSON.stringify(usuario.departamentos ?? []));
}

// Logout "isola a fila" (ver docs/construcao_app_mobile.md §8: "logout
// deve impedir que outro usuário envie a fila anterior") — quem chama
// isso já deve ter confirmado com o operador que operações pendentes
// serão perdidas (ver ConfiguracoesScreen.js), porque descarta a fila
// local inteira e os arquivos de foto ainda não enviados. Sem isso,
// uma pessoa poderia fazer logout com movimentações/conferências na
// fila e, ao logar outra pessoa no mesmo aparelho, a sincronização
// seguinte enviaria essas operações em nome de quem nunca as fez.
export async function limparSessao() {
    await SecureStore.deleteItemAsync(CHAVE_TOKEN_SEGURO);
    const db = await getDb();
    await db.execAsync('DELETE FROM operacoes; DELETE FROM fotos_pendentes; DELETE FROM sync_state;');
    await db.runAsync(
        "DELETE FROM config WHERE chave IN ('usuario_id', 'usuario_nome', 'usuario_papel', 'usuario_terminal', 'usuario_departamentos')"
    );
}

// Identificador estável do aparelho, gerado uma vez e reaproveitado
// em toda sincronização (permite ao backend vincular o dispositivo ao
// usuário — ver achado de auditoria 04/12/2026 sobre reuso de
// dispositivo por outro usuário).
export async function getOrCreateDeviceId() {
    const existente = await getConfig('device_id');
    if (existente) return existente;

    const novoId = Crypto.randomUUID();
    await setConfig('device_id', novoId);
    return novoId;
}

// ---------- cursor de sincronização ----------
// Chave fixa "principal" — ver docs/construcao_app_mobile.md §6.2: o
// cursor é opaco e emitido pelo servidor, nunca calculado localmente.

export async function getCursorSincronizacao() {
    const db = await getDb();
    const linha = await db.getFirstAsync('SELECT cursor FROM sync_state WHERE chave = ?', ['principal']);
    return linha?.cursor ?? null;
}

export async function salvarCursorSincronizacao(cursor) {
    const db = await getDb();
    await db.runAsync(
        `INSERT INTO sync_state (chave, cursor, ultima_sincronizacao_em) VALUES ('principal', ?, datetime('now'))
         ON CONFLICT(chave) DO UPDATE SET cursor = excluded.cursor, ultima_sincronizacao_em = excluded.ultima_sincronizacao_em`,
        [cursor]
    );
}

export async function getUltimaSincronizacaoEm() {
    const db = await getDb();
    const linha = await db.getFirstAsync('SELECT ultima_sincronizacao_em as valor FROM sync_state WHERE chave = ?', ['principal']);
    return linha?.valor ?? null;
}

// ---------- cache de referência (itens / departamentos) ----------

export async function limparCacheReferencia() {
    const db = await getDb();
    await db.execAsync('DELETE FROM itens; DELETE FROM departamentos;');
    await db.runAsync('DELETE FROM sync_state');
}

// Upsert de departamentos (substitui "setores" — ver reformulação de
// 02/12/2026 no backend). Departamento é a unidade de controle de
// acesso agora; diferente de setor, não precisa concatenar terminal
// no nome (terminal virou um campo próprio do item).
export async function upsertDepartamentos(departamentos) {
    const db = await getDb();
    await db.withTransactionAsync(async () => {
        for (const departamento of departamentos) {
            await db.runAsync(
                `INSERT INTO departamentos (id, nome) VALUES (?, ?)
                 ON CONFLICT(id) DO UPDATE SET nome = excluded.nome`,
                [String(departamento.id), departamento.nome]
            );
        }
    });
}

// Upsert de itens a partir de uma página de bootstrap/sync (ver
// api.js e syncService.js). Diferente do upsertItens antigo, isso NÃO
// remove quem não veio na resposta — o pull incremental só traz quem
// mudou, não a lista inteira; um item que sumiu do servidor chega
// como TOMBSTONE explícito (ver removerItensLocais), nunca por
// ausência numa lista.
export async function upsertItens(itens) {
    const db = await getDb();
    await db.withTransactionAsync(async () => {
        for (const item of itens) {
            const primeiraFotoCadastro = (item.fotos ?? []).find((f) => f.tipo === 'cadastro');
            await db.runAsync(
                `INSERT INTO itens
                    (id, descricao, categoria, observacoes, departamento_id, departamento_nome, terminal, localizacao_fisica, situacao_atual, versao, foto_cadastro_url, quantidade, atualizado_em)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
                 ON CONFLICT(id) DO UPDATE SET
                    descricao = excluded.descricao,
                    categoria = excluded.categoria,
                    observacoes = excluded.observacoes,
                    departamento_id = excluded.departamento_id,
                    departamento_nome = excluded.departamento_nome,
                    terminal = excluded.terminal,
                    localizacao_fisica = excluded.localizacao_fisica,
                    situacao_atual = excluded.situacao_atual,
                    versao = excluded.versao,
                    foto_cadastro_url = excluded.foto_cadastro_url,
                    quantidade = excluded.quantidade,
                    atualizado_em = excluded.atualizado_em`,
                [
                    String(item.id),
                    item.descricao,
                    item.categoria ?? null,
                    item.observacoes ?? null,
                    String(item.departamentoId),
                    item.departamento?.nome ?? null,
                    item.terminal ?? null,
                    item.localizacaoFisica ?? null,
                    item.situacaoAtual,
                    item.versao ?? 1,
                    primeiraFotoCadastro?.url ?? null,
                    item.quantidade ?? 1,
                    item.atualizadoEm ?? null,
                ]
            );
        }
    });
}

// Aplica os tombstones recebidos no pull (ver
// docs/construcao_app_mobile.md §5.1) — remove do cache local os
// itens que o servidor confirmou terem sido excluídos.
export async function removerItensLocais(ids) {
    if (!ids || ids.length === 0) return;
    const db = await getDb();
    const marcadores = ids.map(() => '?').join(',');
    await db.runAsync(`DELETE FROM itens WHERE id IN (${marcadores})`, ids.map(String));
}

export async function buscarItemPorId(id) {
    const db = await getDb();
    return db.getFirstAsync('SELECT * FROM itens WHERE id = ?', [String(id)]);
}

// Busca textual — descrição, categoria, localização ou departamento
// (ver docs/construcao_app_mobile.md §4.2: "busca por descrição,
// categoria, departamento, terminal e localização"). Sem scanner nem
// busca por código: a identidade operacional agora é confirmada por
// foto, não por etiqueta bipada.
export async function buscarItensPorTexto(texto) {
    const db = await getDb();
    const termo = `%${texto.trim()}%`;
    return db.getAllAsync(
        `SELECT * FROM itens
         WHERE descricao LIKE ? OR categoria LIKE ? OR localizacao_fisica LIKE ? OR departamento_nome LIKE ?
         ORDER BY descricao ASC`,
        [termo, termo, termo, termo]
    );
}

export async function listarItensLocais() {
    const db = await getDb();
    return db.getAllAsync('SELECT * FROM itens ORDER BY descricao ASC');
}

export async function listarDepartamentosLocais() {
    const db = await getDb();
    return db.getAllAsync('SELECT * FROM departamentos ORDER BY nome ASC');
}

// Aplica localmente o resultado de uma operação MOVIMENTACAO já
// aplicada pelo servidor (status "applied"/"already_applied" — ver
// syncService.js), pra tela refletir a mudança na hora, sem esperar o
// próximo pull incremental. "serverVersion" é o novo baseVersion.
export async function aplicarMovimentacaoNoCacheLocal(itemId, { departamentoNovoId, departamentoNovoNome, situacaoNova, localizacaoNova, serverVersion }) {
    const db = await getDb();
    await db.runAsync(
        `UPDATE itens SET
            departamento_id = COALESCE(?, departamento_id),
            departamento_nome = COALESCE(?, departamento_nome),
            situacao_atual = COALESCE(?, situacao_atual),
            localizacao_fisica = COALESCE(?, localizacao_fisica),
            versao = COALESCE(?, versao)
         WHERE id = ?`,
        [
            departamentoNovoId ? String(departamentoNovoId) : null,
            departamentoNovoNome ?? null,
            situacaoNova ?? null,
            localizacaoNova ?? null,
            serverVersion ?? null,
            String(itemId),
        ]
    );
}

// Reflete no cache local uma edição cadastral feita online (ver
// ItemDetalheScreen.js#salvarEdicao — PUT /itens/:id exige conexão,
// então isso só roda depois de a chamada à API já ter tido sucesso).
export async function aplicarEdicaoNoCacheLocal(itemId, { descricao, categoria, observacoes }) {
    const db = await getDb();
    await db.runAsync('UPDATE itens SET descricao = ?, categoria = ?, observacoes = ? WHERE id = ?', [
        descricao,
        categoria ?? null,
        observacoes ?? null,
        String(itemId),
    ]);
}

// ---------- fila de operações offline (ver docs/construcao_app_mobile.md §5.2) ----------

export async function enfileirarOperacao({ operationId, tipo, itemId, clientItemId, payload, baseVersion }) {
    const db = await getDb();
    await db.runAsync(
        `INSERT INTO operacoes (operation_id, tipo, item_id, client_item_id, payload, base_version, estado)
         VALUES (?, ?, ?, ?, ?, ?, 'PENDENTE')`,
        [
            operationId,
            tipo,
            itemId ? String(itemId) : null,
            clientItemId ?? null,
            JSON.stringify(payload ?? {}),
            baseVersion ?? null,
        ]
    );
}

export async function listarOperacoesPendentes() {
    const db = await getDb();
    const linhas = await db.getAllAsync("SELECT * FROM operacoes WHERE estado IN ('PENDENTE', 'REJEITADO') ORDER BY criado_em ASC");
    return linhas.map((linha) => ({ ...linha, payload: JSON.parse(linha.payload) }));
}

export async function listarFilaCompleta() {
    const db = await getDb();
    const linhas = await db.getAllAsync('SELECT * FROM operacoes ORDER BY criado_em DESC');
    return linhas.map((linha) => ({ ...linha, payload: JSON.parse(linha.payload) }));
}

export async function contarOperacoesPendentes() {
    const db = await getDb();
    const linha = await db.getFirstAsync("SELECT COUNT(*) as total FROM operacoes WHERE estado IN ('PENDENTE', 'REJEITADO')");
    return linha?.total ?? 0;
}

export async function atualizarEstadoOperacao(operationId, { estado, ultimoErro }) {
    const db = await getDb();
    await db.runAsync(
        `UPDATE operacoes SET estado = ?, ultimo_erro = ?, tentativas = tentativas + 1 WHERE operation_id = ?`,
        [estado, ultimoErro ?? null, operationId]
    );
}

// Selo de status do item (ver docs/construcao_app_mobile.md §4.3:
// "Sincronizado", "Alteração pendente" ou "Conflito") — olha só a fila
// local, não faz round-trip com o servidor.
export async function statusFilaDoItem(itemId) {
    const db = await getDb();
    const linha = await db.getFirstAsync(
        `SELECT
            SUM(CASE WHEN estado = 'CONFLITO' THEN 1 ELSE 0 END) as conflitos,
            SUM(CASE WHEN estado IN ('PENDENTE', 'ENVIANDO', 'REJEITADO') THEN 1 ELSE 0 END) as pendentes
         FROM operacoes WHERE item_id = ?`,
        [String(itemId)]
    );
    if (linha?.conflitos > 0) return 'conflito';
    if (linha?.pendentes > 0) return 'pendente';
    return 'sincronizado';
}

export async function removerOperacao(operationId) {
    const db = await getDb();
    await db.runAsync('DELETE FROM operacoes WHERE operation_id = ?', [operationId]);
}

// Fila de Sincronização (ver docs/construcao_app_mobile.md §4.5):
// "tentar novamente" só muda o estado de volta pra PENDENTE — quem
// chama ainda precisa disparar a sincronização de verdade.
export async function reenviarOperacao(operationId) {
    const db = await getDb();
    await db.runAsync("UPDATE operacoes SET estado = 'PENDENTE', ultimo_erro = NULL WHERE operation_id = ?", [operationId]);
}

// Usado na resolução de conflito "reenviar com base no valor atual"
// (ver §6.4) — depois que o cache local já foi atualizado com a
// versão do servidor (ver syncService.js), a operação é reenviada com
// esse novo baseVersion em vez do antigo, que causou o conflito.
export async function atualizarBaseVersionOperacao(operationId, novoBaseVersion) {
    const db = await getDb();
    await db.runAsync("UPDATE operacoes SET base_version = ?, estado = 'PENDENTE', ultimo_erro = NULL WHERE operation_id = ?", [
        novoBaseVersion,
        operationId,
    ]);
}

// ---------- fotos pendentes (ver docs/construcao_app_mobile.md §7) ----------

export async function inserirFotoPendente({ operationId, itemId, localUri, hash, tamanho }) {
    const db = await getDb();
    const id = Crypto.randomUUID();
    await db.runAsync(
        `INSERT INTO fotos_pendentes (id, operation_id, item_id, local_uri, hash, tamanho, status)
         VALUES (?, ?, ?, ?, ?, ?, 'PENDENTE')`,
        [id, operationId, String(itemId), localUri, hash ?? null, tamanho ?? null]
    );
    return id;
}

export async function listarFotosPendentesPorOperacao(operationId) {
    const db = await getDb();
    return db.getAllAsync('SELECT * FROM fotos_pendentes WHERE operation_id = ?', [operationId]);
}

// Fotos ainda sem fotoId do servidor — candidatas a upload na próxima
// sincronização (ver syncService.js#enviarFotosPendentes).
export async function listarFotosPendentesNaoEnviadas() {
    const db = await getDb();
    return db.getAllAsync("SELECT * FROM fotos_pendentes WHERE status != 'ENVIADO'");
}

export async function marcarFotoEnviada(id, fotoServidorId) {
    const db = await getDb();
    await db.runAsync(
        "UPDATE fotos_pendentes SET status = 'ENVIADO', foto_servidor_id = ?, ultimo_erro = NULL WHERE id = ?",
        [String(fotoServidorId), id]
    );
}

export async function marcarFotoComErro(id, mensagemErro) {
    const db = await getDb();
    await db.runAsync("UPDATE fotos_pendentes SET status = 'ERRO', ultimo_erro = ? WHERE id = ?", [mensagemErro, id]);
}

export async function removerFotosPendentesDaOperacao(operationId) {
    const db = await getDb();
    await db.runAsync('DELETE FROM fotos_pendentes WHERE operation_id = ?', [operationId]);
}
