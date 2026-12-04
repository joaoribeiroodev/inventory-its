// Fase 3 do app mobile (ver docs/construcao_app_mobile.md §10/§11):
// campanha de inventário, criada no web (departamento, período,
// equipe, exigência de foto, itens atribuídos). O mobile só lê
// (ver mobile.controller.js#campanhaAtual) — toda escrita de campanha
// é exclusiva do painel web.
const ExcelJS = require('exceljs');
const prisma = require('../lib/prisma');
const { asyncHandler } = require('../utils/asyncHandler');
const { parseId } = require('../utils/parseId');
const { registrarEvento } = require('../utils/logger');
const { temVisaoGlobal, podeOperarDepartamento, filtroDepartamento } = require('../utils/escopoAcesso');

const ROTULOS_RESULTADO = {
    encontrado: 'Encontrado',
    divergente: 'Divergente',
    ausente: 'Ausente',
    nao_acessivel: 'Não acessível',
};
const ROTULOS_STATUS_ITEM = {
    pendente: 'Pendente',
    conferido: 'Conferido',
    divergente: 'Divergente',
    ausente: 'Ausente',
};

function progressoDaCampanha(itens) {
    const porStatus = { pendente: 0, conferido: 0, divergente: 0, ausente: 0 };
    for (const ci of itens) porStatus[ci.status]++;
    return { totalItens: itens.length, ...porStatus };
}

// GET /campanhas — escopado por departamento, igual itens/departamentos.
const listar = asyncHandler(async (req, res) => {
    const campanhas = await prisma.campanha.findMany({
        where: filtroDepartamento(req.usuario),
        include: {
            departamento: { select: { id: true, nome: true } },
            criadoPorUsuario: { select: { nome: true } },
            itens: { select: { status: true } },
            equipe: { select: { usuario: { select: { id: true, nome: true } } } },
        },
        orderBy: { criadoEm: 'desc' },
    });

    res.json(
        campanhas.map((c) => ({
            id: c.id.toString(),
            titulo: c.titulo,
            departamento: { id: c.departamento.id.toString(), nome: c.departamento.nome },
            periodoInicio: c.periodoInicio,
            periodoFim: c.periodoFim,
            exigeFoto: c.exigeFoto,
            status: c.status,
            criadoPorNome: c.criadoPorUsuario.nome,
            criadoEm: c.criadoEm,
            fechadaEm: c.fechadaEm,
            equipe: c.equipe.map((e) => ({ id: e.usuario.id.toString(), nome: e.usuario.nome })),
            progresso: progressoDaCampanha(c.itens),
        }))
    );
});

// GET /campanhas/:id — detalhe com a lista de itens e o status de cada um.
const buscarPorId = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const campanha = await prisma.campanha.findUnique({
        where: { id },
        include: {
            departamento: { select: { id: true, nome: true } },
            equipe: { select: { usuario: { select: { id: true, nome: true } } } },
            itens: {
                include: {
                    item: { select: { id: true, descricao: true, localizacaoFisica: true, quantidade: true } },
                    conferencia: { select: { id: true, resultado: true, observacao: true, timestampEvento: true, quantidadeObservada: true } },
                },
            },
        },
    });
    if (!campanha) return res.status(404).json({ erro: 'Campanha não encontrada' });
    if (!podeOperarDepartamento(req.usuario, campanha.departamentoId)) {
        return res.status(403).json({ erro: 'Sem acesso a esta campanha' });
    }

    res.json({
        id: campanha.id.toString(),
        titulo: campanha.titulo,
        departamento: { id: campanha.departamento.id.toString(), nome: campanha.departamento.nome },
        periodoInicio: campanha.periodoInicio,
        periodoFim: campanha.periodoFim,
        exigeFoto: campanha.exigeFoto,
        status: campanha.status,
        criadoEm: campanha.criadoEm,
        fechadaEm: campanha.fechadaEm,
        equipe: campanha.equipe.map((e) => ({ id: e.usuario.id.toString(), nome: e.usuario.nome })),
        progresso: progressoDaCampanha(campanha.itens),
        itens: campanha.itens.map((ci) => ({
            itemId: ci.item.id.toString(),
            descricao: ci.item.descricao,
            localizacaoFisica: ci.item.localizacaoFisica,
            quantidade: ci.item.quantidade,
            status: ci.status,
            conferencia: ci.conferencia
                ? {
                      id: ci.conferencia.id.toString(),
                      resultado: ci.conferencia.resultado,
                      observacao: ci.conferencia.observacao,
                      timestampEvento: ci.conferencia.timestampEvento,
                      quantidadeObservada: ci.conferencia.quantidadeObservada,
                  }
                : null,
        })),
    });
});

// POST /campanhas — cria a campanha e já atribui itens + equipe
// (body: { departamentoId, titulo, periodoInicio, periodoFim,
//          exigeFoto, itemIds: [...], usuarioIds: [...] }).
// Restrito a admin/gerencia/supervisor (ver rotas).
const criar = asyncHandler(async (req, res) => {
    const { departamentoId, titulo, periodoInicio, periodoFim, exigeFoto, itemIds, usuarioIds } = req.body;

    if (!departamentoId || !titulo?.trim() || !periodoInicio || !periodoFim) {
        return res.status(400).json({ erro: 'departamentoId, titulo, periodoInicio e periodoFim são obrigatórios' });
    }
    if (!Array.isArray(itemIds) || itemIds.length === 0) {
        return res.status(400).json({ erro: 'Informe ao menos um item (itemIds)' });
    }
    if (!Array.isArray(usuarioIds) || usuarioIds.length === 0) {
        return res.status(400).json({ erro: 'Informe ao menos um usuário na equipe (usuarioIds)' });
    }

    const departamentoIdValido = parseId(departamentoId, 'departamentoId');
    if (!podeOperarDepartamento(req.usuario, departamentoIdValido)) {
        return res.status(403).json({ erro: 'Sem acesso a este departamento' });
    }

    const itemIdsValidos = itemIds.map((id) => parseId(id, 'itemId'));
    const usuarioIdsValidos = usuarioIds.map((id) => parseId(id, 'usuarioId'));

    // Todos os itens precisam pertencer ao mesmo departamento da
    // campanha — evita atribuir item de outro departamento por engano
    // (a campanha controla acesso pelo departamento dela, não item a
    // item).
    const itensForaDoDepartamento = await prisma.item.count({
        where: { id: { in: itemIdsValidos }, departamentoId: { not: departamentoIdValido } },
    });
    if (itensForaDoDepartamento > 0) {
        return res.status(400).json({ erro: 'Todos os itens precisam pertencer ao departamento da campanha' });
    }

    const campanha = await prisma.$transaction(async (tx) => {
        const criada = await tx.campanha.create({
            data: {
                departamentoId: departamentoIdValido,
                titulo: titulo.trim(),
                periodoInicio: new Date(periodoInicio),
                periodoFim: new Date(periodoFim),
                exigeFoto: exigeFoto !== false,
                criadoPor: BigInt(req.usuario.id),
            },
        });
        await tx.campanhaEquipe.createMany({
            data: usuarioIdsValidos.map((usuarioId) => ({ campanhaId: criada.id, usuarioId })),
            skipDuplicates: true,
        });
        await tx.campanhaItem.createMany({
            data: itemIdsValidos.map((itemId) => ({ campanhaId: criada.id, itemId })),
            skipDuplicates: true,
        });
        return criada;
    });

    registrarEvento({
        nivel: 'sucesso',
        origem: req.origemCliente,
        acao: 'criar_campanha',
        mensagem: `${req.usuario.nome} criou a campanha "${campanha.titulo}" com ${itemIdsValidos.length} item(ns) e ${usuarioIdsValidos.length} usuário(s) na equipe`,
        usuarioId: req.usuario.id,
        usuarioNome: req.usuario.nome,
        rota: 'POST /campanhas',
    });

    res.status(201).json({ id: campanha.id.toString() });
});

// POST /campanhas/:id/fechar — congela o resultado (doc §10: "o
// fechamento gera relatório e congela o resultado, mantendo correções
// posteriores como eventos novos"). Não apaga/edita campanha_itens —
// só impede novas conferências vinculadas a ela (ver mobile.controller.js).
const fechar = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const campanha = await prisma.campanha.findUnique({ where: { id } });
    if (!campanha) return res.status(404).json({ erro: 'Campanha não encontrada' });
    if (!podeOperarDepartamento(req.usuario, campanha.departamentoId)) {
        return res.status(403).json({ erro: 'Sem acesso a esta campanha' });
    }
    if (campanha.status === 'fechada') {
        return res.status(400).json({ erro: 'Campanha já está fechada' });
    }

    await prisma.campanha.update({
        where: { id },
        data: { status: 'fechada', fechadaEm: new Date(), fechadaPor: BigInt(req.usuario.id) },
    });

    registrarEvento({
        nivel: 'sucesso',
        origem: req.origemCliente,
        acao: 'fechar_campanha',
        mensagem: `${req.usuario.nome} fechou a campanha "${campanha.titulo}"`,
        usuarioId: req.usuario.id,
        usuarioNome: req.usuario.nome,
        rota: `POST /campanhas/${req.params.id}/fechar`,
    });

    res.json({ status: 'fechada' });
});

// POST /campanhas/:id/itens/:itemId/reabrir — doc §10: "cada item é
// conferido uma vez por ciclo, mas pode ser reaberto por supervisor".
// Restrito a admin/gerencia/supervisor (ver rotas) — limpa o vínculo
// com a conferência anterior e volta o item a pendente, SEM apagar a
// conferência em si (ela continua no histórico do item).
const reabrirItem = asyncHandler(async (req, res) => {
    const campanhaId = parseId(req.params.id, 'campanhaId');
    const itemId = parseId(req.params.itemId, 'itemId');

    const campanha = await prisma.campanha.findUnique({ where: { id: campanhaId } });
    if (!campanha) return res.status(404).json({ erro: 'Campanha não encontrada' });
    if (!podeOperarDepartamento(req.usuario, campanha.departamentoId)) {
        return res.status(403).json({ erro: 'Sem acesso a esta campanha' });
    }
    if (campanha.status !== 'aberta') {
        return res.status(400).json({ erro: 'Campanha já está fechada' });
    }

    const resultado = await prisma.campanhaItem.updateMany({
        where: { campanhaId, itemId },
        data: {
            status: 'pendente',
            conferenciaId: null,
            reabertoEm: new Date(),
            reabertoPor: BigInt(req.usuario.id),
        },
    });
    if (resultado.count === 0) {
        return res.status(404).json({ erro: 'Item não está atribuído a esta campanha' });
    }

    registrarEvento({
        nivel: 'info',
        origem: req.origemCliente,
        acao: 'reabrir_item_campanha',
        mensagem: `${req.usuario.nome} reabriu o item ${itemId} na campanha "${campanha.titulo}" para nova conferência`,
        usuarioId: req.usuario.id,
        usuarioNome: req.usuario.nome,
        rota: `POST /campanhas/${req.params.id}/itens/${req.params.itemId}/reabrir`,
    });

    res.json({ status: 'pendente' });
});


// GET /campanhas/:id/exportar/xlsx — relatório da campanha (doc §10:
// "o fechamento gera relatório"; serve tanto aberta quanto fechada,
// pra acompanhar o andamento sem esperar o fechamento).
const exportarXlsx = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const campanha = await prisma.campanha.findUnique({
        where: { id },
        include: {
            departamento: { select: { nome: true } },
            itens: {
                include: {
                    item: { select: { descricao: true, categoria: true, localizacaoFisica: true, quantidade: true } },
                    conferencia: {
                        select: { resultado: true, quantidadeObservada: true, observacao: true, timestampEvento: true, usuario: { select: { nome: true } } },
                    },
                },
                orderBy: { item: { descricao: 'asc' } },
            },
        },
    });
    if (!campanha) return res.status(404).json({ erro: 'Campanha não encontrada' });
    if (!podeOperarDepartamento(req.usuario, campanha.departamentoId)) {
        return res.status(403).json({ erro: 'Sem acesso a esta campanha' });
    }

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'inventory-its';
    workbook.created = new Date();

    const planilha = workbook.addWorksheet('Campanha', { views: [{ state: 'frozen', ySplit: 1 }] });
    planilha.columns = [
        { header: 'Item', key: 'descricao', width: 36 },
        { header: 'Categoria', key: 'categoria', width: 18 },
        { header: 'Localização', key: 'localizacao', width: 24 },
        { header: 'Quantidade cadastrada', key: 'quantidade', width: 16 },
        { header: 'Status na campanha', key: 'status', width: 18 },
        { header: 'Resultado da conferência', key: 'resultado', width: 20 },
        { header: 'Quantidade observada', key: 'quantidadeObservada', width: 16 },
        { header: 'Conferido por', key: 'conferente', width: 24 },
        { header: 'Quando', key: 'quando', width: 20 },
        { header: 'Observação', key: 'observacao', width: 30 },
    ];

    campanha.itens.forEach((ci) => {
        planilha.addRow({
            descricao: ci.item.descricao,
            categoria: ci.item.categoria ?? '',
            localizacao: ci.item.localizacaoFisica ?? '',
            quantidade: ci.item.quantidade,
            status: ROTULOS_STATUS_ITEM[ci.status] ?? ci.status,
            resultado: ci.conferencia ? (ROTULOS_RESULTADO[ci.conferencia.resultado] ?? ci.conferencia.resultado) : '',
            quantidadeObservada: ci.conferencia?.quantidadeObservada ?? '',
            conferente: ci.conferencia?.usuario?.nome ?? '',
            quando: ci.conferencia?.timestampEvento ?? '',
            observacao: ci.conferencia?.observacao ?? '',
        });
    });

    const linhaCabecalho = planilha.getRow(1);
    linhaCabecalho.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    linhaCabecalho.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF2563EB' } };
    linhaCabecalho.height = 20;
    planilha.getColumn('quando').numFmt = 'dd/mm/yyyy hh:mm';
    planilha.autoFilter = { from: { row: 1, column: 1 }, to: { row: 1, column: planilha.columns.length } };

    const nomeArquivo = `campanha-${campanha.titulo.replace(/[^a-zA-Z0-9]+/g, '-').toLowerCase()}.xlsx`;
    res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
    res.setHeader('Content-Disposition', `attachment; filename="${nomeArquivo}"`);
    await workbook.xlsx.write(res);
    res.end();
});

module.exports = { listar, buscarPorId, criar, fechar, reabrirItem, exportarXlsx };
