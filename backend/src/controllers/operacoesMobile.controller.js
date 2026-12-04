// Fase 3 (doc §12, critério de aceite ainda não coberto: "o web
// consegue consultar pendências, conflitos e auditoria de cada
// operação"). A tabela operacoes_mobile já existe desde a Fase 1
// (ver mobile.controller.js#operations — é a fonte de idempotência);
// este controller só expõe uma leitura dela pro painel web, não
// escreve nada. "Pendência" aqui é uma operação nunca enviada pelo
// app ainda — isso não existe no servidor por definição (o servidor
// só sabe de operações que CHEGARAM), então o que esta rota mostra é
// o que o doc chama de "conflitos e operações rejeitadas" (§9) mais o
// histórico completo pra auditoria.
const prisma = require('../lib/prisma');
const { asyncHandler } = require('../utils/asyncHandler');
const { temVisaoGlobal, departamentosDoUsuario } = require('../utils/escopoAcesso');

const STATUS_VALIDOS = ['applied', 'already_applied', 'conflict', 'rejected'];
const LIMITE_PADRAO = 50;
const LIMITE_MAXIMO = 200;

// GET /mobile-operacoes?status=conflict&limit=50&antes=<ISO> — lista
// paginada (cursor pelo timestamp de criação, decrescente), mais nova
// primeiro. "antes" é o criadoEm (ISO) do último item da página
// anterior. Escopada por departamento via o item da operação quando
// ele existe; operações sem itemId (ex: rejeitada antes de resolver o
// item) só aparecem pra quem tem visão global, pra não vazar nada
// entre departamentos por falta de informação pra filtrar.
//
// A PK de OperacaoMobile é operationId (um UUID, não ordenável), por
// isso a paginação usa criadoEm em vez de "id" como em todo outro
// controller (ver schema.prisma#OperacaoMobile).
const listar = asyncHandler(async (req, res) => {
    const { status, antes } = req.query;
    if (status && !STATUS_VALIDOS.includes(status)) {
        return res.status(400).json({ erro: `status inválido — use um de: ${STATUS_VALIDOS.join(', ')}` });
    }
    const limite = Math.min(Number.parseInt(req.query.limit, 10) || LIMITE_PADRAO, LIMITE_MAXIMO);

    const where = {
        ...(status ? { status } : {}),
        ...(antes ? { criadoEm: { lt: new Date(antes) } } : {}),
    };

    // operacoes_mobile.item_id referencia itens(id) sem FK declarada no
    // Prisma (campo solto — ver schema.prisma), então não dá pra
    // filtrar por departamento direto na query: buscamos uma margem
    // maior e filtramos em JS logo abaixo (ver "filtradas").
    const operacoes = await prisma.operacaoMobile.findMany({
        where,
        orderBy: { criadoEm: 'desc' },
        take: limite * 3,
    });

    const itemIds = [...new Set(operacoes.filter((o) => o.itemId).map((o) => o.itemId))];
    const itens = await prisma.item.findMany({
        where: { id: { in: itemIds } },
        select: { id: true, descricao: true, departamentoId: true },
    });
    const itemPorId = new Map(itens.map((i) => [i.id.toString(), i]));

    const deptIdsPermitidos = temVisaoGlobal(req.usuario)
        ? null
        : new Set(departamentosDoUsuario(req.usuario));

    const usuarioIds = [...new Set(operacoes.map((o) => o.usuarioId))];
    const usuarios = await prisma.usuario.findMany({ where: { id: { in: usuarioIds } }, select: { id: true, nome: true } });
    const usuarioPorId = new Map(usuarios.map((u) => [u.id.toString(), u]));

    const filtradas = operacoes.filter((o) => {
        if (!o.itemId) return deptIdsPermitidos === null; // sem item: só visão global vê
        const item = itemPorId.get(o.itemId.toString());
        if (!item) return deptIdsPermitidos === null;
        return deptIdsPermitidos === null || deptIdsPermitidos.has(item.departamentoId.toString());
    });

    res.json(
        filtradas.slice(0, limite).map((o) => {
            const item = o.itemId ? itemPorId.get(o.itemId.toString()) : null;
            const usuario = usuarioPorId.get(o.usuarioId.toString());
            return {
                operationId: o.operationId,
                tipo: o.tipo,
                status: o.status,
                motivo: o.motivo,
                serverVersion: o.serverVersion,
                item: item ? { id: item.id.toString(), descricao: item.descricao } : null,
                usuario: usuario ? { id: usuario.id.toString(), nome: usuario.nome } : null,
                criadoEm: o.criadoEm,
            };
        })
    );
});

module.exports = { listar };
