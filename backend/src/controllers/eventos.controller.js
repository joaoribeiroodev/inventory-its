const prisma = require('../lib/prisma');
const { asyncHandler } = require('../utils/asyncHandler');
const { registrarEvento } = require('../utils/logger');

/**
 * Recalcula o cache de estado atual (setorAtualId / situacaoAtual)
 * de um item a partir do HISTÓRICO COMPLETO de eventos, ordenado
 * pelo timestamp do aparelho (não pela ordem de chegada).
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

    let setorAtualId = null;
    let situacaoAtual = 'bom';

    for (const evento of eventos) {
        if (evento.setorNovoId !== null) setorAtualId = evento.setorNovoId;
        if (evento.situacaoNova !== null) situacaoAtual = evento.situacaoNova;
    }

    await tx.item.update({
        where: { id: itemId },
        data: { setorAtualId, situacaoAtual },
    });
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
 *       "itemId": "42",              // preferido — ver abaixo
 *       "itemCodigo": "INV-000042",  // fallback legado — ver abaixo
 *       "setorNovoId": 3,            // opcional
 *       "situacaoNova": "bom",       // opcional
 *       "observacao": "...",         // opcional
 *       "timestampEvento": "2026-09-29T14:32:00-03:00"
 *     },
 *     ...
 *   ]
 * }
 *
 * "itemId" é o identificador preferido desde que "codigo" deixou de
 * ser único no banco (etiqueta de patrimônio física duplicada entre
 * dois itens — ver schema.prisma): resolver só por "codigo" seria
 * ambíguo, podia aplicar a movimentação no item físico errado. Apps
 * atualizados sempre mandam itemId; "itemCodigo" continua aceito só
 * como fallback pra eventos que já estavam na fila offline de algum
 * aparelho ANTES dessa mudança — nesse caso pega o primeiro item que
 * bater com o código (melhor possível sem o id; a fila normalmente
 * sincroniza assim que a conexão volta, então esse caso tende a
 * desaparecer sozinho).
 */
const sincronizar = asyncHandler(async (req, res) => {
    const { dispositivoIdentificador, eventos } = req.body;

    if (!dispositivoIdentificador || !Array.isArray(eventos)) {
        return res.status(400).json({
            erro: 'Informe dispositivoIdentificador e um array de eventos',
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
        const { uuidEvento, itemId, itemCodigo, setorNovoId, situacaoNova, observacao, timestampEvento } = evento;

        if (!uuidEvento || (!itemId && !itemCodigo) || !timestampEvento) {
            resultados.push({ uuidEvento, status: 'erro', motivo: 'campos obrigatórios ausentes' });
            continue;
        }

        // Cada evento do lote é isolado num try/catch próprio — ANTES,
        // um erro inesperado em UM evento (ex: setorNovoId apontando
        // pra um setor já excluído, violando a FK) derrubava a
        // requisição inteira com 500, perdendo o resultado de todos os
        // outros eventos do lote — inclusive os que já tinham sido
        // gravados com sucesso ANTES do erro, já que o recomputo do
        // cache (abaixo) só rodava se o loop inteiro terminasse sem
        // lançar (ver auditoria QA).
        try {
            // Idempotência: já processado antes? não faz nada, só confirma
            const jaExiste = await prisma.eventoMovimentacao.findUnique({ where: { uuidEvento } });
            if (jaExiste) {
                resultados.push({ uuidEvento, status: 'ja_processado' });
                continue;
            }

            // Preferência por itemId (ver comentário acima) — "codigo"
            // não é mais único, então só dá pra usar findUnique com o id.
            const item = itemId
                ? await prisma.item.findUnique({ where: { id: BigInt(itemId) } })
                : await prisma.item.findFirst({ where: { codigo: itemCodigo } });
            if (!item) {
                resultados.push({ uuidEvento, status: 'erro', motivo: 'item não encontrado' });
                continue;
            }

            // Valida o setor de destino ANTES de tentar o INSERT —
            // sem isso, um setor excluído entre a hora em que o
            // aparelho ficou offline e a hora da sincronização estourava
            // uma violação de FK não tratada.
            let setorNovoIdValido = null;
            if (setorNovoId) {
                setorNovoIdValido = BigInt(setorNovoId);
                const setorExiste = await prisma.setor.findUnique({ where: { id: setorNovoIdValido } });
                if (!setorExiste) {
                    resultados.push({ uuidEvento, status: 'erro', motivo: 'setor de destino não existe mais' });
                    continue;
                }
            }

            await prisma.eventoMovimentacao.create({
                data: {
                    uuidEvento,
                    itemId: item.id,
                    usuarioId: BigInt(req.usuario.id),
                    dispositivoId: dispositivo.id,
                    setorAnteriorId: item.setorAtualId,
                    setorNovoId: setorNovoIdValido,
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

module.exports = { sincronizar };
