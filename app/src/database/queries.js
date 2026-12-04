// Funções de acesso ao banco local. Nada de SQL espalhado pelas
// telas — tudo passa por aqui.
//
// Fase 1 da reformulação do app mobile (ver
// docs/construcao_app_mobile.md): reescrito pro schema novo
// (departamentos/itens/operacoes/fotos_pendentes/sync_state — ver
// db.js). Guardar o token em armazenamento seguro do sistema (em vez
// da tabela "config" simples) é item da Fase 2 (§8/Fase 2 item 6 do
// doc) — não mexido aqui de propósito, pra não misturar duas
// reformulações numa mudança só.
import Constants from 'expo-constants';
import * as Crypto from 'expo-crypto';
import { getDb } from './db';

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
    return getConfig('auth_token');
}

export async function getUsuarioAtual() {
    const nome = await getConfig('usuario_nome');
    const papel = await getConfig('usuario_papel');
    const departamentosJson = await getConfig('usuario_departamentos');
    if (!nome) return null;
    return {
        nome,
        papel,
        // ids dos departamentos que o usuário enxerga (vazio = visão
        // global — ver backend/src/utils/escopoAcesso.js#temVisaoGlobal)
        departamentos: departamentosJson ? JSON.parse(departamentosJson) : [],
    };
}

export async function salvarSessao({ token, usuario }) {
    await setConfig('auth_token', token);
    await setConfig('usuario_nome', usuario.nome);
    await setConfig('usuario_papel', usuario.papel);
    await setConfig('usuario_departamentos', JSON.stringify(usuario.departamentos ?? []));
}

export async function limparSessao() {
    const db = await getDb();
    await db.runAsync(
        "DELETE FROM config WHERE chave IN ('auth_token', 'usuario_nome', 'usuario_papel', 'usuario_departamentos')"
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
                    (id, descricao, categoria, observacoes, departamento_id, departamento_nome, terminal, localizacao_fisica, situacao_atual, versao, foto_cadastro_url, atualizado_em)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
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

export async function removerOperacao(operationId) {
    const db = await getDb();
    await db.runAsync('DELETE FROM operacoes WHERE operation_id = ?', [operationId]);
}
