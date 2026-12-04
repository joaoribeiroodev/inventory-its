const prisma = require('../lib/prisma');
const { asyncHandler } = require('../utils/asyncHandler');
const { registrarEvento } = require('../utils/logger');
const { podeOperarDepartamento } = require('../utils/escopoAcesso');

/**
 * Recalcula o cache de estado atual (departamentoId / situacaoAtual
 * / localizacaoFisica) de um item a partir do HISTÓRICO COMPLETO de
 * eventos, ordenado pelo timestamp do aparelho (não pela ordem de
 * chegada).
 *
 * Isso é o que torna a sincronização robusta a eventos que chegam
 * fora de ordem (ex: um tablet ficou 2 dias offline e sincroniza
 * eventos "antigos" depois de eventos mais recentes de outro
 * aparelho): sempre refazemos o replay completo, então o resultado
 * final é sempre consistente, independente da ordem de chegada.
 */
async function recomputarCacheItem(tx, itemId) {
    const eventos = await tx.eventoMovimentacao.findMany({
        where: { itemId },
        orderBy: { timestampEvento: 'asc' },
    });

    let departamentoId = null;
    let situacaoAtual = 'bom';
    let localizacaoFisica = null;

    for (const evento of eventos) {
        if (evento.departamentoNovoId !== null) departamentoId = evento.departamentoNovoId;
        if (evento.situacaoNova !== null) situacaoAtual = evento.situacaoNova;
        if (evento.localizacaoNovaTexto !== null) localizacaoFisica = evento.localizacaoNovaTexto;
    }

    const dados = { situacaoAtual, localizacaoFisica };
    // departamentoId é obrigatório no schema (NOT NULL) — só sobrescreve
    // se o replay encontrou algum evento com departamento novo definido;
    // item sempre nasce com um departamento (ver itens.controller.js),
    // então isso só muda o campo quando realmente houve movimentação.
    if (departamentoId !== null) dados.departamentoId = departamentoId;

    await tx.item.update({ where: { id: itemId }, data: dados });
}

/**
 * POST /eventos/sync
 *
 * Recebe a fila de eventos pendentes de um dispositivo (gerados
 * offline) e processa em lote. Idempotente por uuidEvento: reenviar
 * o mesmo evento (ex: app não recebeu confirmação e tenta de novo)
 * não duplica nada.
 *
 * Body esperado:
 * {
 *   "dispositivoIdentificador": "expo-device-id-xyz",
 *   "eventos": [
 *     {
 *       "uuidEvento": "uuid-gerado-no-app",
 *       "itemId": "42",
 *       "departamentoNovoId": 3,       // opcional
 *       "situacaoNova": "bom",         // opcional
 *       "localizacaoNova": "Sala 2",   // opcional, texto livre
 *       "observacao": "...",           // opcional
 *       "timestampEvento": "2026-09-29T14:32:00-03:00"
 *     },
 *     ...
 *   ]
 * }
 *
 * REFORMULAÇÃO 02/12/2026: não existe mais "itemCodigo" como
 * fallback — bipagem de etiqueta foi removida (ver proposta de
 * reformulação), então todo evento chega com itemId.
 */
// Achado de auditoria 04/12/2026: sem limite nenhum, um lote gigante
// consumia CPU/memória/conexões numa chamada só — lote por sincronização
// (não por dia; o app pode chamar de novo logo em seguida se sobrar fila).
const LIMITE_LOTE_EVENTOS = 100;

const sincronizar = asyncHandler(async (req, res) => {
    const { dispositivoIdentificador, eventos } = req.body;

    if (!dispositivoIdentificador || !Array.isArray(eventos)) {
        return res.status(400).json({
            erro: 'Informe dispositivoIdentificador e um array de eventos',
        });
    }
    if (eventos.length > LIMITE_LOTE_EVENTOS) {
        return res.status(400).json({
            erro: `Lote excede o limite de ${LIMITE_LOTE_EVENTOS} eventos por sincronização — envie em lotes menores`,
        });
    }

    // Achado de auditoria 04/12/2026: o upsert antigo só olhava pro
    // "identificador" do dispositivo, sem checar se ele já pertencia a
    // OUTRO usuário — nesse caso, a sincronização passava normalmente e
    // associava a atividade de uma conta ao dispositivo registrado por
    // outra. Agora, se o identificador já existe com outro dono, a
    // sincronização é recusada em vez de reatribuir silenciosamente.
    const dispositivoExistente = await prisma.dispositivo.findUnique({
        where: { identificador: dispositivoIdentificador },
    });
    if (dispositivoExistente && dispositivoExistente.usuarioId.toString() !== String(req.usuario.id)) {
        return res.status(403).json({
            erro: 'Esse dispositivo já está registrado para outro usuário — faça logout/login novamente no app',
        });
    }

    const dispositivo = await prisma.dispositivo.upsert({
        where: { identificador: dispositivoIdentificador },
        update: { ultimaSincronizacaoEm: new Date() },
        create: {
            identificador: dispositivoIdentificador,
            usuarioId: BigInt(req.usuario.id),
            ultimaSincronizacaoEm: new Date(),
        },
    });

    const resultados = [];
    const itensAfetados = new Set();

    for (const evento of eventos) {
        const {
            uuidEvento,
            itemId,
            departamentoNovoId,
            situacaoNova,
            localizacaoNova,
            observacao,
            timestampEvento,
        } = evento;

        if (!uuidEvento || !itemId || !timestampEvento) {
            resultados.push({ uuidEvento, status: 'erro', motivo: 'campos obrigatórios ausentes' });
            continue;
        }

        // Cada evento do lote é isolado num try/catch próprio — um erro
        // inesperado em UM evento não derruba o lote inteiro (ver
        // auditoria QA).
        try {
            const jaExiste = await prisma.eventoMovimentacao.findUnique({ where: { uuidEvento } });
            if (jaExiste) {
                resultados.push({ uuidEvento, status: 'ja_processado' });
                continue;
            }

            const item = await prisma.item.findUnique({ where: { id: BigInt(itemId) } });
            if (!item) {
                resultados.push({ uuidEvento, status: 'erro', motivo: 'item não encontrado' });
                continue;
            }
            if (!podeOperarDepartamento(req.usuario, item.departamentoId)) {
                resultados.push({ uuidEvento, status: 'erro', motivo: 'sem acesso ao departamento do item' });
                continue;
            }

            let departamentoNovoIdValido = null;
            if (departamentoNovoId) {
                departamentoNovoIdValido = BigInt(departamentoNovoId);
                if (!podeOperarDepartamento(req.usuario, departamentoNovoIdValido)) {
                    resultados.push({ uuidEvento, status: 'erro', motivo: 'sem acesso ao departamento de destino' });
                    continue;
                }
                const departamentoExiste = await prisma.departamento.findUnique({ where: { id: departamentoNovoIdValido } });
                if (!departamentoExiste) {
                    resultados.push({ uuidEvento, status: 'erro', motivo: 'departamento de destino não existe mais' });
                    continue;
                }
            }

            await prisma.eventoMovimentacao.create({
                data: {
                    uuidEvento,
                    itemId: item.id,
                    usuarioId: BigInt(req.usuario.id),
                    dispositivoId: dispositivo.id,
                    departamentoAnteriorId: item.departamentoId,
                    departamentoNovoId: departamentoNovoIdValido,
                    localizacaoAnteriorTexto: item.localizacaoFisica,
                    localizacaoNovaTexto: localizacaoNova ?? null,
                    situacaoAnterior: item.situacaoAtual,
                    situacaoNova: situacaoNova ?? null,
                    observacao: observacao ?? null,
                    timestampEvento: new Date(timestampEvento),
                },
            });

            itensAfetados.add(item.id.toString());
            resultados.push({ uuidEvento, status: 'sincronizado' });
        } catch (err) {
            console.error('[eventos.sync] falha ao processar evento', uuidEvento, err);
            resultados.push({ uuidEvento, status: 'erro', motivo: 'falha inesperada ao processar evento' });
        }
    }

    // Recalcula o cache só dos itens que realmente receberam
    // eventos novos nesta chamada
    await prisma.$transaction(async (tx) => {
        for (const id of itensAfetados) {
            await recomputarCacheItem(tx, BigInt(id));
        }
    });

    const erros = resultados.filter((r) => r.status === 'erro').length;
    const sincronizados = resultados.filter((r) => r.status === 'sincronizado').length;

    registrarEvento({
        nivel: erros > 0 ? 'aviso' : 'sucesso',
        origem: 'app',
        acao: 'sincronizar_eventos',
        mensagem: `Sincronização do dispositivo "${dispositivoIdentificador}": ${sincronizados} evento(s) aplicado(s)${
            erros > 0 ? `, ${erros} com erro` : ''
        } (${eventos.length} no total)`,
        detalhes: erros > 0 ? JSON.stringify(resultados.filter((r) => r.status === 'erro')) : null,
        usuarioId: req.usuario.id,
        usuarioNome: req.usuario.nome,
        rota: 'POST /eventos/sync',
    });

    res.json({ resultados });
});

// Exportado pra ser reaproveitado por mobile.controller.js
// (POST /api/v1/mobile/operations, tipo MOVIMENTACAO) — mesma lógica
// de recálculo, pra não ter duas implementações divergentes do que é
// "o estado atual de um item" a partir do histórico de eventos.
module.exports = { sincronizar, recomputarCacheItem };
