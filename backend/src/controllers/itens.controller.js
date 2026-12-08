const crypto = require('crypto');
const ExcelJS = require('exceljs');
const prisma = require('../lib/prisma');
const { asyncHandler } = require('../utils/asyncHandler');
const { parseId } = require('../utils/parseId');
const { registrarEvento } = require('../utils/logger');
const { filtroDepartamento, podeOperarDepartamento, restritoPorTerminal, podeOperarTerminal } = require('../utils/escopoAcesso');
const { ROTULOS_TERMINAL } = require('../utils/terminal');
const { assinarUrlFoto } = require('../utils/assinaturaFoto');

const TERMINAIS_VALIDOS = Object.keys(ROTULOS_TERMINAL);

// Achado de auditoria 04/12/2026: /uploads virou uma rota assinada
// (ver app.js), então toda vez que a API devolve um item com fotos,
// precisa trocar a url crua salva no banco por uma versão assinada e
// com validade — ver utils/assinaturaFoto.js.
function comFotosAssinadas(item) {
    if (!item?.fotos) return item;
    return { ...item, fotos: item.fotos.map((foto) => ({ ...foto, url: assinarUrlFoto(foto.url) })) };
}

// Teto de segurança pra GET /itens e /itens/sync (achado de auditoria
// 04/12/2026: hoje não existe limite nenhum, o que deixa o custo da
// consulta crescer sem controle junto com o inventário). Isso NÃO é a
// paginação de verdade por cursor prevista pro contrato /api/v1 do
// app mobile novo (ver docs/construcao_app_mobile.md, Fase 1) — é só
// um limite duro pra essas duas rotas não aceitarem um "me dê tudo"
// ilimitado enquanto essa reformulação maior não chega.
const LIMITE_PADRAO_ITENS = 500;
const LIMITE_MAXIMO_ITENS = 2000;

function limiteParaConsulta(valorQuery) {
    const valor = Number.parseInt(valorQuery, 10);
    if (!Number.isFinite(valor) || valor <= 0) return LIMITE_PADRAO_ITENS;
    return Math.min(valor, LIMITE_MAXIMO_ITENS);
}

// Reformulação 02/12/2026 (ver backend/prisma/schema.prisma):
//  - "codigo"/"numeroEtiqueta"/"patrimonioDuplicado"/"etiquetaImpressa"
//    (bipagem de etiqueta de patrimônio) foram REMOVIDOS. A
//    confirmação de que um item é o item certo agora é por FOTO
//    (ver model Foto) — a infraestrutura de upload/serving dela é
//    tratada à parte, junto do Modo Auditoria de Departamento.
//  - "setorAtualId" virou "departamentoId" (controle de acesso) +
//    "localizacaoFisica" (texto livre, só descritivo — não trava
//    mais o cadastro a uma lista fechada de setores).

const ROTULOS_SITUACAO = {
    bom: 'Bom',
    ruim: 'Ruim',
};
const SITUACOES_VALIDAS = Object.keys(ROTULOS_SITUACAO);

// Monta o "where" da listagem/exportação a partir dos filtros da
// query string, JÁ combinado com o escopo de departamento do
// usuário autenticado (admin/gerência: todos; demais: só os
// departamentos a que têm acesso — ver escopoAcesso.js). Isso
// garante que a visão por departamento vale tanto pro painel quanto
// pra exportação, e nunca depende de o front-end "esquecer" de
// mandar um filtro.
function construirFiltro(usuario, { departamentoId, situacao, busca }) {
    const buscaLimpa = busca?.trim();

    const escopo = filtroDepartamento(usuario);
    const filtroExplicito = departamentoId ? { departamentoId: BigInt(departamentoId) } : {};

    return {
        ...escopo,
        ...filtroExplicito,
        ...(situacao ? { situacaoAtual: situacao } : {}),
        ...(buscaLimpa
            ? {
                  OR: [
                      { descricao: { contains: buscaLimpa, mode: 'insensitive' } },
                      { categoria: { contains: buscaLimpa, mode: 'insensitive' } },
                      { localizacaoFisica: { contains: buscaLimpa, mode: 'insensitive' } },
                  ],
              }
            : {}),
    };
}

// GET /itens — listagem completa (painel web), com filtros simples
// e escopo de departamento aplicado automaticamente.
const listar = asyncHandler(async (req, res) => {
    const itens = await prisma.item.findMany({
        where: construirFiltro(req.usuario, req.query),
        include: { departamento: true, fotos: true },
        orderBy: { criadoEm: 'desc' },
        take: limiteParaConsulta(req.query.limit),
    });

    res.json(itens.map(comFotosAssinadas));
});

// GET /itens/exportar/xlsx — relatório da lista de itens em planilha
// formatada (mesmos filtros e escopo da listagem do painel).
const exportarXlsx = asyncHandler(async (req, res) => {
    const itens = await prisma.item.findMany({
        where: construirFiltro(req.usuario, req.query),
        include: { departamento: true },
        orderBy: { criadoEm: 'desc' },
    });

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'inventory-its';
    workbook.created = new Date();

    const planilha = workbook.addWorksheet('Itens', {
        views: [{ state: 'frozen', ySplit: 1 }],
    });

    planilha.columns = [
        { header: 'Descrição', key: 'descricao', width: 40 },
        { header: 'Quantidade', key: 'quantidade', width: 12 },
        { header: 'Categoria', key: 'categoria', width: 20 },
        { header: 'Departamento', key: 'departamento', width: 24 },
        { header: 'Terminal', key: 'terminal', width: 18 },
        { header: 'Localização física', key: 'localizacao', width: 28 },
        { header: 'Observações', key: 'observacoes', width: 30 },
        { header: 'Situação', key: 'situacao', width: 18 },
        { header: 'Cadastrado em', key: 'criadoEm', width: 20 },
    ];

    itens.forEach((item) => {
        planilha.addRow({
            descricao: item.descricao,
            quantidade: item.quantidade,
            categoria: item.categoria ?? '',
            departamento: item.departamento?.nome ?? '',
            terminal: ROTULOS_TERMINAL[item.terminal] ?? '',
            localizacao: item.localizacaoFisica ?? '',
            observacoes: item.observacoes ?? '',
            situacao: ROTULOS_SITUACAO[item.situacaoAtual] ?? item.situacaoAtual,
            criadoEm: item.criadoEm,
        });
    });

    const linhaCabecalho = planilha.getRow(1);
    linhaCabecalho.font = { bold: true, color: { argb: 'FFFFFFFF' } };
    linhaCabecalho.fill = {
        type: 'pattern',
        pattern: 'solid',
        fgColor: { argb: 'FF2563EB' },
    };
    linhaCabecalho.alignment = { vertical: 'middle' };
    linhaCabecalho.height = 20;

    planilha.getColumn('criadoEm').numFmt = 'dd/mm/yyyy hh:mm';

    planilha.autoFilter = {
        from: { row: 1, column: 1 },
        to: { row: 1, column: planilha.columns.length },
    };

    planilha.eachRow((row, numeroLinha) => {
        row.eachCell((celula) => {
            celula.border = {
                bottom: { style: 'thin', color: { argb: 'FFE5E7EB' } },
            };
            if (numeroLinha > 1) {
                celula.alignment = { vertical: 'middle' };
            }
        });
    });

    const dataArquivo = new Date().toISOString().slice(0, 10);

    res.setHeader(
        'Content-Type',
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet'
    );
    res.setHeader(
        'Content-Disposition',
        `attachment; filename="itens-${dataArquivo}.xlsx"`
    );

    await workbook.xlsx.write(res);
    res.end();
});

// GET /itens/sync — lista enxuta para o cache local do app
// (só os campos que o app precisa para funcionar offline), já
// restrita ao escopo de departamento do usuário — o app nunca
// baixa pro cache local itens de departamento que a pessoa não
// tem acesso.
const sync = asyncHandler(async (req, res) => {
    const itens = await prisma.item.findMany({
        where: filtroDepartamento(req.usuario),
        select: {
            id: true,
            descricao: true,
            categoria: true,
            observacoes: true,
            localizacaoFisica: true,
            situacaoAtual: true,
            quantidade: true,
            departamentoId: true,
            departamento: { select: { id: true, nome: true } },
        },
        orderBy: { id: 'asc' },
        take: limiteParaConsulta(req.query.limit),
    });

    res.json(
        itens.map((item) => ({
            id: item.id,
            descricao: item.descricao,
            categoria: item.categoria,
            observacoes: item.observacoes,
            localizacaoFisica: item.localizacaoFisica,
            situacaoAtual: item.situacaoAtual,
            quantidade: item.quantidade,
            departamentoId: item.departamentoId,
            departamento: item.departamento?.nome ?? null,
        }))
    );
});

// GET /itens/:id — detalhe completo (painel / app online)
const buscarPorId = asyncHandler(async (req, res) => {
    const item = await prisma.item.findUnique({
        where: { id: parseId(req.params.id) },
        include: { departamento: true, fotos: true },
    });

    if (!item) {
        return res.status(404).json({ erro: 'Item não encontrado' });
    }
    if (!podeOperarDepartamento(req.usuario, item.departamentoId)) {
        return res.status(403).json({ erro: 'Sem acesso a esse departamento' });
    }

    res.json(comFotosAssinadas(item));
});

// GET /itens/:id/eventos — histórico completo (buscado sob demanda,
// nunca cacheado localmente no app)
const listarHistorico = asyncHandler(async (req, res) => {
    const item = await prisma.item.findUnique({ where: { id: parseId(req.params.id) } });
    if (!item) {
        return res.status(404).json({ erro: 'Item não encontrado' });
    }
    if (!podeOperarDepartamento(req.usuario, item.departamentoId)) {
        return res.status(403).json({ erro: 'Sem acesso a esse departamento' });
    }

    const eventos = await prisma.eventoMovimentacao.findMany({
        where: { itemId: item.id },
        include: {
            usuario: { select: { nome: true } },
            departamentoAnterior: { select: { nome: true } },
            departamentoNovo: { select: { nome: true } },
        },
        orderBy: { timestampEvento: 'desc' },
    });

    res.json(eventos);
});

// POST /itens — cadastro de novo item (exige conexão; papel: admin,
// gerência, supervisor, encarregado ou operador — ver rota; quem
// não tem acesso global só pode cadastrar dentro do(s) seu(s)
// departamento(s)).
const criar = asyncHandler(async (req, res) => {
    const { descricao, categoria, observacoes, departamentoId, terminal, localizacaoFisica, situacaoInicial, quantidade } = req.body;

    if (!descricao) {
        return res.status(400).json({ erro: 'Descrição é obrigatória' });
    }
    if (!departamentoId) {
        return res.status(400).json({ erro: 'Departamento é obrigatório' });
    }
    if (situacaoInicial && !SITUACOES_VALIDAS.includes(situacaoInicial)) {
        return res.status(400).json({ erro: 'Situação inválida' });
    }
    // Pra quem é restrito por terminal (operador — ver
    // escopoAcesso.js), o terminal do item é travado no terminal do
    // próprio usuário mais abaixo; não faz sentido validar aqui um
    // valor que vai ser ignorado.
    if (!restritoPorTerminal(req.usuario) && terminal && !TERMINAIS_VALIDOS.includes(terminal)) {
        return res.status(400).json({ erro: 'Terminal inválido' });
    }
    // Quantidade agregada (achado do usuário 04/12/2026: N unidades
    // idênticas exigiam N cadastros separados — ver Item.quantidade
    // no schema). Default 1 se não informado; sempre inteiro >= 1.
    const quantidadeValida = quantidade === undefined || quantidade === null || quantidade === '' ? 1 : Number.parseInt(quantidade, 10);
    if (!Number.isInteger(quantidadeValida) || quantidadeValida < 1) {
        return res.status(400).json({ erro: 'Quantidade precisa ser um número inteiro de pelo menos 1' });
    }

    const departamentoIdValido = parseId(departamentoId, 'departamentoId');
    if (!podeOperarDepartamento(req.usuario, departamentoIdValido)) {
        return res.status(403).json({ erro: 'Sem acesso a esse departamento' });
    }

    const departamento = await prisma.departamento.findUnique({ where: { id: departamentoIdValido } });
    if (!departamento) {
        return res.status(400).json({ erro: 'Departamento informado não existe' });
    }

    // Achado do usuário 08/12/2026: operador só pode cadastrar item no
    // seu próprio terminal — em vez de confiar no valor que o cliente
    // manda (fácil de adulterar), o terminal do item nasce travado no
    // terminal atual do usuário (revalidado do banco a cada request,
    // ver middlewares/auth.js), ignorando qualquer coisa enviada no
    // corpo da requisição. Os demais papéis continuam livres pra
    // informar (ou não) um terminal qualquer.
    const terminalFinal = restritoPorTerminal(req.usuario) ? req.usuario.terminal : terminal || null;

    const item = await prisma.item.create({
        data: {
            descricao,
            categoria: categoria ?? null,
            observacoes: observacoes ?? null,
            departamentoId: departamentoIdValido,
            terminal: terminalFinal,
            localizacaoFisica: localizacaoFisica?.trim() || null,
            situacaoAtual: situacaoInicial ?? 'bom',
            quantidade: quantidadeValida,
            criadoPor: parseId(req.usuario.id, 'usuarioId'),
        },
        include: { departamento: true },
    });

    // Primeiro evento do histórico de movimentação do item — registra
    // automaticamente quem cadastrou, quando e em qual departamento o
    // item nasceu, do mesmo jeito que um EventoMovimentacao normal
    // (ver registrarMovimentacao abaixo), só sem "anterior" porque o
    // item ainda não existia. Sem isso, "Histórico de movimentação"
    // ficava vazio até a primeira movimentação manual, mesmo o item já
    // tendo um responsável e uma situação inicial desde o cadastro.
    await prisma.eventoMovimentacao.create({
        data: {
            uuidEvento: crypto.randomUUID(),
            itemId: item.id,
            usuarioId: parseId(req.usuario.id, 'usuarioId'),
            departamentoAnteriorId: null,
            departamentoNovoId: item.departamentoId,
            localizacaoAnteriorTexto: null,
            localizacaoNovaTexto: item.localizacaoFisica,
            situacaoAnterior: null,
            situacaoNova: item.situacaoAtual,
            observacao: 'Cadastro do item',
            timestampEvento: item.criadoEm,
        },
    });

    registrarEvento({
        nivel: 'sucesso',
        origem: req.origemCliente,
        acao: 'criar_item',
        mensagem: `${req.usuario.nome} cadastrou o item "${item.descricao}" em "${departamento.nome}"`,
        usuarioId: req.usuario.id,
        usuarioNome: req.usuario.nome,
        rota: 'POST /itens',
    });

    res.status(201).json(item);
});

// PUT /itens/:id — edição de dados cadastrais. Exige conexão — não
// passa pela fila de eventos offline (ver decisão de arquitetura:
// sem mecanismo de resolução de conflito para esse tipo de edição).
const atualizar = asyncHandler(async (req, res) => {
    const { descricao, categoria, observacoes, terminal, localizacaoFisica, quantidade } = req.body;
    const itemId = parseId(req.params.id);

    // Pra quem é restrito por terminal (operador), o valor enviado
    // aqui é ignorado (ver mais abaixo) — não faz sentido validar.
    if (!restritoPorTerminal(req.usuario) && terminal !== undefined && terminal && !TERMINAIS_VALIDOS.includes(terminal)) {
        return res.status(400).json({ erro: 'Terminal inválido' });
    }
    let quantidadeValida;
    if (quantidade !== undefined) {
        quantidadeValida = Number.parseInt(quantidade, 10);
        if (!Number.isInteger(quantidadeValida) || quantidadeValida < 1) {
            return res.status(400).json({ erro: 'Quantidade precisa ser um número inteiro de pelo menos 1' });
        }
    }

    const atual = await prisma.item.findUnique({ where: { id: itemId } });
    if (!atual) {
        return res.status(404).json({ erro: 'Item não encontrado' });
    }
    if (!podeOperarDepartamento(req.usuario, atual.departamentoId)) {
        return res.status(403).json({ erro: 'Sem acesso a esse departamento' });
    }
    // Achado do usuário 08/12/2026: sem isso, PUT /itens/:id era uma
    // porta dos fundos pra toda a restrição de terminal em criar()/
    // aplicarConferencia() — um operador não podia CADASTRAR nem
    // CONFERIR item de outro terminal, mas podia simplesmente EDITAR
    // um pra reescrever o terminal pro que quisesse (inclusive editar
    // um item que já nem era do seu terminal, já que só o
    // departamento era checado acima). Agora exige o mesmo acesso de
    // terminal que as outras ações, e o valor enviado no corpo nunca é
    // usado pra esse papel (trava no do próprio usuário, igual criar()).
    if (!podeOperarTerminal(req.usuario, atual.terminal)) {
        return res.status(403).json({ erro: 'Sem acesso ao terminal desse item' });
    }
    const terminalFinal = restritoPorTerminal(req.usuario) ? req.usuario.terminal : terminal;

    const item = await prisma.item.update({
        where: { id: itemId },
        data: {
            ...(descricao !== undefined ? { descricao } : {}),
            ...(categoria !== undefined ? { categoria } : {}),
            ...(observacoes !== undefined ? { observacoes } : {}),
            ...(terminalFinal !== undefined ? { terminal: terminalFinal || null } : {}),
            ...(localizacaoFisica !== undefined ? { localizacaoFisica: localizacaoFisica?.trim() || null } : {}),
            ...(quantidade !== undefined ? { quantidade: quantidadeValida } : {}),
            // Fase 1 da reformulação do app mobile — ver comentário no
            // schema (Item.versao): toda alteração cadastral ou de
            // movimentação incrementa a versão, que é o "baseVersion"
            // usado pra detectar conflito numa operação offline.
            versao: { increment: 1 },
        },
        include: { departamento: true },
    });

    registrarEvento({
        nivel: 'sucesso',
        origem: req.origemCliente,
        acao: 'atualizar_item',
        mensagem: `${req.usuario.nome} editou o cadastro do item "${item.descricao}"${
            item.departamento ? ` (${item.departamento.nome})` : ''
        }`,
        usuarioId: req.usuario.id,
        usuarioNome: req.usuario.nome,
        rota: `PUT /itens/${req.params.id}`,
    });

    res.json(item);
});

// POST /itens/:id/movimentar — registra mudança de departamento
// e/ou situação e/ou localização física. Gera um EventoMovimentacao
// normal, então entra no mesmo histórico e é compatível com a
// lógica de recomputo usada pela sincronização do app.
const registrarMovimentacao = asyncHandler(async (req, res) => {
    const { departamentoNovoId, situacaoNova, localizacaoNova, observacao } = req.body;
    const itemId = parseId(req.params.id);

    const item = await prisma.item.findUnique({ where: { id: itemId } });
    if (!item) {
        return res.status(404).json({ erro: 'Item não encontrado' });
    }
    if (!podeOperarDepartamento(req.usuario, item.departamentoId)) {
        return res.status(403).json({ erro: 'Sem acesso a esse departamento' });
    }

    if (departamentoNovoId === undefined && !situacaoNova && localizacaoNova === undefined) {
        return res.status(400).json({ erro: 'Informe ao menos um campo para movimentar' });
    }
    if (situacaoNova && !SITUACOES_VALIDAS.includes(situacaoNova)) {
        return res.status(400).json({ erro: 'Situação inválida' });
    }

    let departamentoNovoIdValido = null;
    if (departamentoNovoId) {
        departamentoNovoIdValido = parseId(departamentoNovoId, 'departamentoNovoId');
        if (!podeOperarDepartamento(req.usuario, departamentoNovoIdValido)) {
            return res.status(403).json({ erro: 'Sem acesso ao departamento de destino' });
        }
        const departamento = await prisma.departamento.findUnique({ where: { id: departamentoNovoIdValido } });
        if (!departamento) {
            return res.status(400).json({ erro: 'Departamento informado não existe' });
        }
    }

    await prisma.eventoMovimentacao.create({
        data: {
            uuidEvento: crypto.randomUUID(),
            itemId,
            usuarioId: parseId(req.usuario.id, 'usuarioId'),
            departamentoAnteriorId: item.departamentoId,
            departamentoNovoId: departamentoNovoIdValido,
            localizacaoAnteriorTexto: item.localizacaoFisica,
            localizacaoNovaTexto: localizacaoNova !== undefined ? (localizacaoNova?.trim() || null) : null,
            situacaoAnterior: item.situacaoAtual,
            situacaoNova: situacaoNova ?? null,
            observacao: observacao ?? null,
            timestampEvento: new Date(),
        },
    });

    const atualizado = await prisma.item.update({
        where: { id: itemId },
        data: {
            ...(departamentoNovoId !== undefined ? { departamentoId: departamentoNovoIdValido } : {}),
            ...(situacaoNova ? { situacaoAtual: situacaoNova } : {}),
            ...(localizacaoNova !== undefined ? { localizacaoFisica: localizacaoNova?.trim() || null } : {}),
            versao: { increment: 1 }, // ver comentário equivalente em atualizar()
        },
        include: { departamento: true },
    });

    registrarEvento({
        nivel: 'sucesso',
        origem: req.origemCliente,
        acao: 'movimentar_item',
        mensagem: `${req.usuario.nome} registrou movimentação do item "${item.descricao}"${
            atualizado.departamento ? ` → departamento "${atualizado.departamento.nome}"` : ''
        }${situacaoNova ? ` (situação: ${situacaoNova})` : ''}`,
        usuarioId: req.usuario.id,
        usuarioNome: req.usuario.nome,
        rota: `POST /itens/${req.params.id}/movimentar`,
    });

    res.json(atualizado);
});

// DELETE /itens/:id — exclui o item (só admin/gerência; ver rota).
// Os eventos de movimentação e fotos são removidos em cascata pelo
// próprio banco (onDelete: Cascade no schema).
const excluir = asyncHandler(async (req, res) => {
    const itemId = parseId(req.params.id);

    const item = await prisma.item.findUnique({ where: { id: itemId }, include: { departamento: true } });
    if (!item) {
        return res.status(404).json({ erro: 'Item não encontrado' });
    }
    // Faltava essa checagem (achado de auditoria 04/12/2026): a rota
    // libera admin E gerência, mas gerência hoje é escopada por
    // departamento igual supervisor (decisão de 03/12) — sem isso,
    // uma gerência conseguia excluir item de QUALQUER departamento só
    // sabendo o ID, mesmo sem acesso a ele. Toda outra função deste
    // arquivo (criar/atualizar/movimentar/buscarPorId) já checa isso;
    // excluir/excluirVarios eram as únicas exceções.
    if (!podeOperarDepartamento(req.usuario, item.departamentoId)) {
        return res.status(403).json({ erro: 'Sem acesso a esse departamento' });
    }

    // Fase 1 da reformulação do app mobile: grava o tombstone ANTES de
    // apagar o item, na mesma transação — é assim que o pull
    // incremental do app (GET /api/v1/mobile/sync) fica sabendo que
    // esse item sumiu, em vez de só parar de aparecer silenciosamente.
    await prisma.$transaction([
        prisma.itemRemovido.create({ data: { id: item.id, departamentoId: item.departamentoId } }),
        prisma.item.delete({ where: { id: itemId } }),
    ]);

    const localItem = item.departamento ? ` (estava em "${item.departamento.nome}")` : '';

    registrarEvento({
        nivel: 'sucesso',
        origem: req.origemCliente,
        acao: 'excluir_item',
        mensagem: `${req.usuario.nome} excluiu o item "${item.descricao}"${localItem}`,
        usuarioId: req.usuario.id,
        usuarioNome: req.usuario.nome,
        rota: `DELETE /itens/${req.params.id}`,
    });

    res.status(204).end();
});

// POST /itens/excluir-lote — exclui vários itens de uma vez (só
// admin/gerência; ver rota).
const excluirVarios = asyncHandler(async (req, res) => {
    const { itemIds } = req.body;

    if (!Array.isArray(itemIds) || itemIds.length === 0) {
        return res.status(400).json({ erro: 'Informe ao menos um item' });
    }

    const ids = itemIds.map((id) => parseId(id, 'itemId'));

    const encontrados = await prisma.item.findMany({
        where: { id: { in: ids } },
        include: { departamento: true },
    });

    // Mesmo achado da exclusão individual (ver excluir() acima): a
    // rota libera admin/gerência por papel, mas gerência é escopada
    // por departamento. Em vez de rejeitar o lote inteiro quando um
    // ID está fora do escopo, separamos os que podem ser excluídos
    // dos que não podem — admin nunca cai no segundo grupo (visão
    // global), então isso só afeta gerência tentando um ID de fora.
    const autorizados = encontrados.filter((item) => podeOperarDepartamento(req.usuario, item.departamentoId));
    const idsAutorizados = autorizados.map((item) => item.id);
    const idsIgnorados = encontrados
        .filter((item) => !podeOperarDepartamento(req.usuario, item.departamentoId))
        .map((item) => item.id.toString());

    // Mesmo tombstone da exclusão individual (ver excluir() acima),
    // aplicado a cada item do lote antes de apagar.
    const resultado = idsAutorizados.length > 0
        ? await prisma.$transaction(async (tx) => {
              await tx.itemRemovido.createMany({
                  data: autorizados.map((item) => ({ id: item.id, departamentoId: item.departamentoId })),
              });
              return tx.item.deleteMany({ where: { id: { in: idsAutorizados } } });
          })
        : { count: 0 };

    const listaDetalhada = autorizados
        .map((i) => `#${i.id} — "${i.descricao}"${i.departamento ? ` — ${i.departamento.nome}` : ''}`)
        .join('\n');

    registrarEvento({
        nivel: idsIgnorados.length > 0 ? 'aviso' : 'sucesso',
        origem: req.origemCliente,
        acao: 'excluir_itens_lote',
        mensagem: `${req.usuario.nome} excluiu ${resultado.count} item(ns) em lote${
            idsIgnorados.length > 0 ? ` (${idsIgnorados.length} ignorado(s) por falta de acesso ao departamento)` : ''
        }`,
        detalhes: listaDetalhada || null,
        usuarioId: req.usuario.id,
        usuarioNome: req.usuario.nome,
        rota: 'POST /itens/excluir-lote',
    });

    res.json({ excluidos: resultado.count, ignorados: idsIgnorados });
});

module.exports = {
    listar,
    exportarXlsx,
    sync,
    buscarPorId,
    listarHistorico,
    criar,
    atualizar,
    registrarMovimentacao,
    excluir,
    excluirVarios,
    // Reexportados pra reaproveitar em mobile.controller.js (GET
    // /api/v1/mobile/bootstrap) sem duplicar as mesmas listas.
    SITUACOES_VALIDAS,
    TERMINAIS_VALIDOS,
    comFotosAssinadas,
};
