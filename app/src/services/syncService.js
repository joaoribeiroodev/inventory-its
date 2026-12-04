// Orquestra a sincronização: puxar cache de referência (itens/
// departamentos) e empurrar a fila de operações pendentes.
//
// Fase 1 da reformulação do app mobile (ver
// docs/construcao_app_mobile.md §6): troca o antigo "full sync"
// (baixar tudo de novo toda vez) por bootstrap (uma vez, no início) +
// pull incremental por cursor (nas vezes seguintes), e a fila de
// eventos simples por uma fila de operações com baseVersion/estado
// explícito — ver src/database/db.js e queries.js.
//
// Usado em 3 momentos:
//   1. Botão "Testar e reconectar" na tela de Configurações
//      (troca de servidor → limpa cache de referência → bootstrap)
//   2. Quando a conectividade volta (ver ConnectivityContext)
//   3. Puxão manual (ex: pull-to-refresh na lista de itens)
import { api, testarConexao } from './api';
import {
    upsertItens,
    upsertDepartamentos,
    removerItensLocais,
    limparCacheReferencia,
    listarOperacoesPendentes,
    removerOperacao,
    atualizarEstadoOperacao,
    aplicarMovimentacaoNoCacheLocal,
    getOrCreateDeviceId,
    setConfig,
    getCursorSincronizacao,
    salvarCursorSincronizacao,
    listarFotosPendentesNaoEnviadas,
    listarFotosPendentesPorOperacao,
    marcarFotoEnviada,
    marcarFotoComErro,
    removerFotosPendentesDaOperacao,
} from '../database/queries';

// Upload das fotos capturadas offline (ver docs/construcao_app_mobile.md
// §7) — roda ANTES do push de operações: uma operação CONFERENCIA só
// pode ser enviada depois que toda foto vinculada a ela já tiver um
// fotoId do servidor (ver enviarOperacoesPendentes abaixo). Cada foto
// é tentada de forma independente — a falha de uma não trava as
// outras nem a sincronização como um todo.
export async function enviarFotosPendentes() {
    const pendentes = await listarFotosPendentesNaoEnviadas();
    let enviadas = 0;
    let falharam = 0;

    for (const foto of pendentes) {
        try {
            const resposta = await api.enviarFoto(foto.item_id, { uri: foto.local_uri }, 'confirmacao');
            await marcarFotoEnviada(foto.id, resposta.id);
            enviadas += 1;
        } catch (err) {
            // Fica marcada ERRO mas continua na fila — tentada de novo na
            // próxima sincronização (ver FilaScreen.js).
            await marcarFotoComErro(foto.id, err.message);
            falharam += 1;
        }
    }

    return { enviadas, falharam };
}

// Primeira carga (sem cursor ainda) — ver docs/construcao_app_mobile.md
// §6.1. Substitui o antigo atualizarCacheReferencia() baseado em
// buscarItensParaSync()/buscarSetores() (que já não existiam mais no
// backend atual).
export async function carregarEstadoInicial() {
    const resposta = await api.bootstrap();

    await upsertDepartamentos(resposta.departamentos);
    await upsertItens(resposta.itensIniciais);
    await salvarCursorSincronizacao(resposta.cursor);

    // Bootstrap já devolve a primeira página de itens; se o inventário
    // for maior que o limite de uma página, o resto chega pelo pull
    // incremental logo em seguida (mesma lógica de "continuar
    // buscando enquanto temMais" do puxarIncremental abaixo).
    if (resposta.temMais) {
        await puxarIncremental();
    }

    return {
        totalDepartamentos: resposta.departamentos.length,
        totalItens: resposta.itensIniciais.length,
        versaoMinimaApp: resposta.versaoMinimaApp,
    };
}

// Pull incremental (ver §6.2): só o que mudou (ou foi excluído) desde
// o cursor salvo da última vez. Continua buscando enquanto o servidor
// sinalizar "temMais", pra não deixar uma sincronização pela metade
// numa rede lenta.
export async function puxarIncremental() {
    let cursor = await getCursorSincronizacao();
    let totalItens = 0;
    let totalRemovidos = 0;
    let temMais = true;

    while (temMais) {
        const pagina = await api.sincronizarCursor(cursor);

        if (pagina.itens.length > 0) await upsertItens(pagina.itens);
        if (pagina.removidos.length > 0) await removerItensLocais(pagina.removidos.map((r) => r.id));

        await salvarCursorSincronizacao(pagina.cursor);

        totalItens += pagina.itens.length;
        totalRemovidos += pagina.removidos.length;
        cursor = pagina.cursor;
        temMais = pagina.temMais;
    }

    return { totalItens, totalRemovidos };
}

// Envia a fila de operações pendentes (ver §6.3/§6.4). Idempotente do
// lado do servidor (operationId), então reenviar em caso de falha de
// rede no meio do caminho é seguro.
export async function enviarOperacoesPendentes() {
    await enviarFotosPendentes();

    const todasPendentes = await listarOperacoesPendentes();
    if (todasPendentes.length === 0) return { aplicadas: 0, conflitos: 0, rejeitadas: 0, aguardandoFoto: 0 };

    // Operação CONFERENCIA só viaja com fotoIds (nunca a foto em si —
    // ver §7) e só depois que TODAS as fotos vinculadas a ela já têm
    // fotoId do servidor (ver enviarFotosPendentes acima). Uma
    // conferência cuja foto ainda não subiu (sem conexão boa o
    // bastante, por exemplo) simplesmente fica de fora deste lote —
    // não é erro, só espera o próximo ciclo.
    const prontasParaEnvio = [];
    let aguardandoFoto = 0;
    for (const op of todasPendentes) {
        if (op.tipo !== 'CONFERENCIA') {
            prontasParaEnvio.push({ ...op, payloadFinal: op.payload });
            continue;
        }
        const fotos = await listarFotosPendentesPorOperacao(op.operation_id);
        const todasEnviadas = fotos.length > 0 && fotos.every((f) => f.status === 'ENVIADO');
        if (!todasEnviadas) {
            aguardandoFoto += 1;
            continue;
        }
        prontasParaEnvio.push({
            ...op,
            payloadFinal: { ...op.payload, fotoIds: fotos.map((f) => f.foto_servidor_id) },
        });
    }

    if (prontasParaEnvio.length === 0) return { aplicadas: 0, conflitos: 0, rejeitadas: 0, aguardandoFoto };

    const pendentes = prontasParaEnvio;
    const deviceId = await getOrCreateDeviceId();

    const payload = pendentes.map((op) => ({
        operationId: op.operation_id,
        tipo: op.tipo,
        itemId: op.item_id,
        baseVersion: op.base_version,
        payload: op.payloadFinal,
    }));

    const { resultados } = await api.enviarOperacoes(deviceId, payload);

    let aplicadas = 0;
    let conflitos = 0;
    let rejeitadas = 0;

    for (const resultado of resultados) {
        const operacaoOriginal = pendentes.find((op) => op.operation_id === resultado.operationId);

        if (resultado.status === 'applied' || resultado.status === 'already_applied') {
            if (operacaoOriginal?.tipo === 'MOVIMENTACAO') {
                await aplicarMovimentacaoNoCacheLocal(operacaoOriginal.item_id, {
                    departamentoNovoId: operacaoOriginal.payload.departamentoNovoId,
                    situacaoNova: operacaoOriginal.payload.situacaoNova,
                    localizacaoNova: operacaoOriginal.payload.localizacaoNova,
                    serverVersion: resultado.serverVersion,
                });
            }
            if (operacaoOriginal?.tipo === 'CONFERENCIA') {
                // As fotos já estão permanentemente vinculadas no
                // servidor (ver aplicarConferencia no backend) — a linha
                // local de fotos_pendentes só existia pra rastrear o
                // upload, não precisa mais existir.
                await removerFotosPendentesDaOperacao(resultado.operationId);
            }
            await removerOperacao(resultado.operationId);
            aplicadas += 1;
        } else if (resultado.status === 'conflict') {
            // Não decide sozinho (ver §6.4: "o servidor não deve aceitar
            // 'último pacote recebido' como regra geral") — fica marcada
            // pra Fila de Sincronização mostrar e o operador decidir
            // (manter servidor / reenviar com base no valor atual /
            // marcar divergência). A tela de conflito em si é Fase 2.
            await atualizarEstadoOperacao(resultado.operationId, {
                estado: 'CONFLITO',
                ultimoErro: `Servidor está na versão ${resultado.serverVersion}`,
            });
            if (resultado.itemAtual) await upsertItens([resultado.itemAtual]);
            conflitos += 1;
        } else {
            // "rejected" — fica na fila marcada, visível na tela de Fila
            // (ver §4.5: "nunca apagar a fila inteira silenciosamente").
            await atualizarEstadoOperacao(resultado.operationId, {
                estado: 'REJEITADO',
                ultimoErro: resultado.motivo ?? 'Rejeitado pelo servidor',
            });
            rejeitadas += 1;
        }
    }

    return { aplicadas, conflitos, rejeitadas, aguardandoFoto };
}

// Sincronização completa: primeiro envia o que está pendente (para
// não perder movimentação feita offline), depois atualiza o cache de
// referência com o estado mais recente do servidor.
export async function sincronizacaoCompleta() {
    const envio = await enviarOperacoesPendentes();
    const cursorExistente = await getCursorSincronizacao();
    const cache = cursorExistente ? await puxarIncremental() : await carregarEstadoInicial();
    return { ...envio, ...cache };
}

// Chamado pela tela de Configurações ao trocar o endereço do
// servidor. Testa a conexão ANTES de aplicar qualquer mudança — se
// falhar, nada é alterado.
export async function testarEReconectar(novoEndereco) {
    await testarConexao(novoEndereco); // lança erro se não conseguir conectar

    await setConfig('server_url', novoEndereco);

    // Troca de servidor/ambiente — descarta cache de referência e
    // cursor antigos (podem ser de outro ambiente). A fila de
    // operações pendentes NUNCA é apagada aqui.
    await limparCacheReferencia();

    return sincronizacaoCompleta();
}
