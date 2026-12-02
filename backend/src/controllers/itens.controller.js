const crypto = require('crypto');
const ExcelJS = require('exceljs');
const prisma = require('../lib/prisma');
const { asyncHandler } = require('../utils/asyncHandler');
const { parseId } = require('../utils/parseId');
const { proximoNumeroDisponivel } = require('../utils/codigoGerado');
const { registrarEvento } = require('../utils/logger');
const { nomeCompletoSetor, ROTULOS_TERMINAL } = require('../utils/terminal');

const ROTULOS_SITUACAO = {
    bom: 'Bom',
    ruim: 'Ruim',
};
const SITUACOES_VALIDAS = Object.keys(ROTULOS_SITUACAO);

// Monta o "where" da listagem/exportação a partir dos filtros da
// query string. Usado tanto em listar() quanto em exportarXlsx() pra
// manter os dois sempre em sincronia.
//
// Dois ajustes importantes aqui (a busca estava "quebrada" antes
// disso):
//  - `mode: 'insensitive'` em todo campo de texto: sem isso, o
//    Postgres compara "contains" com diferença entre maiúsculas e
//    minúsculas (ex. buscar "notebook" não achava "Notebook Dell").
//  - busca também olha numeroEtiqueta, não só codigo — necessário
//    agora que muitos itens ficam com codigo = null até a etiqueta
//    ser impressa (ver codigoGerado.js), mas já têm numeroEtiqueta
//    física lida/importada.
function construirFiltro({ setorId, terminal, situacao, busca }) {
    const buscaLimpa = busca?.trim();

    return {
        ...(setorId ? { setorAtualId: BigInt(setorId) } : {}),
        // Filtro por terminal sem setor específico — útil pra ver
        // "tudo do São Joaquim", por exemplo, sem escolher um
        // departamento. Ignorado se "setorId" já foi informado (mais
        // específico).
        ...(terminal && !setorId ? { setorAtual: { terminal } } : {}),
        ...(situacao ? { situacaoAtual: situacao } : {}),
        ...(buscaLimpa
            ? {
                  OR: [
                      { codigo: { contains: buscaLimpa, mode: 'insensitive' } },
                      { descricao: { contains: buscaLimpa, mode: 'insensitive' } },
                      { numeroEtiqueta: { contains: buscaLimpa, mode: 'insensitive' } },
                  ],
              }
            : {}),
    };
}

// GET /itens — listagem completa (painel web), com filtros simples.
const listar = asyncHandler(async (req, res) => {
    const itens = await prisma.item.findMany({
        where: construirFiltro(req.query),
        include: { setorAtual: true },
        orderBy: { criadoEm: 'desc' },
    });

    res.json(itens);
});

// GET /itens/exportar/xlsx — relatório da lista de itens em planilha
// formatada (mesmos filtros da listagem do painel).
const exportarXlsx = asyncHandler(async (req, res) => {
    const itens = await prisma.item.findMany({
        where: construirFiltro(req.query),
        include: { setorAtual: true },
        orderBy: { criadoEm: 'desc' },
    });

    const workbook = new ExcelJS.Workbook();
    workbook.creator = 'inventory-its';
    workbook.created = new Date();

    const planilha = workbook.addWorksheet('Itens', {
        views: [{ state: 'frozen', ySplit: 1 }],
    });

    planilha.columns = [
        { header: 'Código', key: 'codigo', width: 16 },
        { header: 'Descrição', key: 'descricao', width: 40 },
        { header: 'Categoria', key: 'categoria', width: 20 },
        { header: 'Terminal', key: 'terminal', width: 18 },
        { header: 'Setor atual', key: 'setor', width: 24 },
        { header: 'Observações', key: 'observacoes', width: 30 },
        { header: 'Situação', key: 'situacao', width: 18 },
        { header: 'Etiqueta', key: 'etiqueta', width: 14 },
        { header: 'Cadastrado em', key: 'criadoEm', width: 20 },
    ];

    itens.forEach((item) => {
        planilha.addRow({
            codigo: item.codigo,
            descricao: item.descricao,
            categoria: item.categoria ?? '',
            terminal: ROTULOS_TERMINAL[item.setorAtual?.terminal] ?? '',
            setor: item.setorAtual?.nome ?? '',
            observacoes: item.observacoes ?? '',
            situacao: ROTULOS_SITUACAO[item.situacaoAtual] ?? item.situacaoAtual,
            etiqueta: item.etiquetaImpressa ? 'Impressa' : 'Pendente',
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
// (só os campos que o app precisa para funcionar offline —
// ver decisão de arquitetura: sem histórico, sem dados extras)
const sync = asyncHandler(async (req, res) => {
    const itens = await prisma.item.findMany({
        // Item sem código ainda (sem etiqueta física impressa nem
        // gerada) não tem o que ser escaneado — não faz sentido levar
        // pro cache offline do app.
        where: { codigo: { not: null } },
        select: {
            id: true,
            codigo: true,
            numeroEtiqueta: true,
            patrimonioDuplicado: true,
            descricao: true,
            categoria: true,
            observacoes: true,
            situacaoAtual: true,
            setorAtual: { select: { nome: true, terminal: true } },
        },
    });

    res.json(
        itens.map((item) => ({
            id: item.id,
            codigo: item.codigo,
            numeroEtiqueta: item.numeroEtiqueta,
            patrimonioDuplicado: item.patrimonioDuplicado,
            descricao: item.descricao,
            categoria: item.categoria,
            observacoes: item.observacoes,
            situacaoAtual: item.situacaoAtual,
            // Cache do app é só um texto exibível (ver cache "setores"
            // no SQLite do app) — não precisa saber do enum Terminal,
            // só mostrar "Terminal — Setor" já pronto.
            setorAtual: nomeCompletoSetor(item.setorAtual),
        }))
    );
});

// GET /itens/codigo/:codigo — busca pelo texto lido do código de
// barras/QR Code (modo online).
//
// "codigo" NÃO é mais único no banco (ver schema.prisma): uma
// etiqueta de patrimônio física pode estar colada em mais de um bem
// por engano, e aí dois itens diferentes têm o mesmo código de
// verdade — sem sufixo inventado. Por isso a busca é sempre por
// "quantos itens batem com esse texto" (por codigo OU numeroEtiqueta,
// que são defensivamente checados os dois): 0 → não encontrado, 1 →
// abre direto, mais de 1 → devolve a lista pra quem bipou escolher o
// item físico certo (ver "patrimonioDuplicado").
const buscarPorCodigo = asyncHandler(async (req, res) => {
    // Trim defensivo aqui também (não só no front): um leitor de
    // código de barras USB, ou a câmera decodificando uma etiqueta
    // mal impressa, às vezes manda espaço/quebra de linha sobrando
    // no texto — sem isso, a comparação exata falha silenciosamente
    // e cai pro 404, mesmo o item existindo.
    const codigo = String(req.params.codigo ?? '').trim();

    if (!codigo) {
        return res.status(404).json({ erro: 'Item não encontrado' });
    }

    let candidatos = await prisma.item.findMany({
        where: { OR: [{ codigo }, { numeroEtiqueta: codigo }] },
        include: { setorAtual: true },
    });

    // Fallback extra: etiqueta de patrimônio lida com zero(s) à
    // esquerda a mais ou a menos do que está gravado no banco (ex.
    // câmera/leitor devolve "09637" e o cadastro tem "9637", ou
    // vice-versa). Só entra aqui se nada bateu na tentativa exata
    // acima, e só pra código puramente numérico.
    if (candidatos.length === 0 && /^\d+$/.test(codigo)) {
        const semZerosEsquerda = codigo.replace(/^0+(?=\d)/, '');
        if (semZerosEsquerda !== codigo) {
            candidatos = await prisma.item.findMany({
                where: {
                    OR: [{ codigo: semZerosEsquerda }, { numeroEtiqueta: semZerosEsquerda }],
                },
                include: { setorAtual: true },
            });
        }
    }

    if (candidatos.length === 0) {
        return res.status(404).json({ erro: 'Item não encontrado' });
    }
    if (candidatos.length === 1) {
        return res.json(candidatos[0]);
    }

    res.json({ ambiguo: true, itens: candidatos });
});

// GET /itens/:id — detalhe completo (painel / app online)
const buscarPorId = asyncHandler(async (req, res) => {
    const item = await prisma.item.findUnique({
        where: { id: parseId(req.params.id) },
        include: { setorAtual: true },
    });

    if (!item) {
        return res.status(404).json({ erro: 'Item não encontrado' });
    }

    res.json(item);
});

// GET /itens/:id/eventos — histórico completo (buscado sob demanda,
// nunca cacheado localmente no app — ver decisão de arquitetura)
const listarHistorico = asyncHandler(async (req, res) => {
    const eventos = await prisma.eventoMovimentacao.findMany({
        where: { itemId: parseId(req.params.id) },
        include: {
            usuario: { select: { nome: true } },
            setorAnterior: { select: { nome: true, terminal: true } },
            setorNovo: { select: { nome: true, terminal: true } },
        },
        orderBy: { timestampEvento: 'desc' },
    });

    res.json(eventos);
});

// POST /itens — cadastro de novo item (exige conexão; papel:
// admin ou cadastrador).
//
// O código do item (padrão patrimônio, só dígitos) só existe quando
// existe uma etiqueta física correspondente:
//
//  1. O item já tem uma etiqueta de patrimônio física (foi lida por
//     QR/código de barras, ou digitada na mão) — usamos esse número
//     direto como código, sem inventar nada.
//  2. O item não tem etiqueta física nenhuma ainda — NÃO geramos
//     código nenhum aqui. Ele fica com codigo=null até alguém decidir
//     imprimir uma etiqueta pra ele de verdade — é só nesse momento
//     (gerar lote, adicionar a um lote ou baixar o CSV avulso do
//     item — ver lotes.controller.js e exportarCsv abaixo) que um
//     número é gerado, pra nunca existir código no sistema sem
//     existir etiqueta física pra ele (ver conversa com o João).
//
// etiquetaImpressa acompanha isso: item com etiqueta física (caso 1)
// já está com etiqueta "resolvida" fisicamente, então nasce com
// etiquetaImpressa=true — não faz sentido aparecer como "pendente"
// numa etiqueta que já existe colada no equipamento. Só o caso 2
// nasce pendente de verdade (false), e vira true quando alguém manda
// imprimir via lote/CSV avulso.
//
// "codigo" não é mais único no banco (ver schema.prisma) — cadastrar
// um item com um numeroEtiqueta que já existe em outro item NÃO é
// mais um erro 409: é um caso real (a mesma etiqueta física colada em
// mais de um bem por engano). Em vez de bloquear, marca os dois como
// "patrimonioDuplicado" pra aparecer sinalizado no painel/app, e quem
// bipar essa etiqueta recebe a lista dos itens pra escolher o certo
// (ver buscarPorCodigo acima).
const criar = asyncHandler(async (req, res) => {
    const { descricao, categoria, observacoes, setorInicialId, situacaoInicial, numeroEtiqueta } = req.body;

    if (!descricao) {
        return res.status(400).json({ erro: 'Descrição é obrigatória' });
    }
    if (situacaoInicial && !SITUACOES_VALIDAS.includes(situacaoInicial)) {
        return res.status(400).json({ erro: 'Situação inválida' });
    }

    const setorInicialIdValido = setorInicialId ? parseId(setorInicialId, 'setorInicialId') : null;
    if (setorInicialIdValido) {
        const setor = await prisma.setor.findUnique({ where: { id: setorInicialIdValido } });
        if (!setor) {
            return res.status(400).json({ erro: 'Setor informado não existe' });
        }
    }

    const codigo = numeroEtiqueta ? String(numeroEtiqueta).trim() : null;

    const item = await prisma.$transaction(async (tx) => {
        const outrosComMesmoCodigo = codigo
            ? await tx.item.findMany({ where: { codigo }, select: { id: true } })
            : [];
        const duplicado = outrosComMesmoCodigo.length > 0;

        const novoItem = await tx.item.create({
            data: {
                codigo,
                numeroEtiqueta: codigo,
                patrimonioDuplicado: duplicado,
                descricao,
                categoria: categoria ?? null,
                observacoes: observacoes ?? null,
                setorAtualId: setorInicialIdValido,
                situacaoAtual: situacaoInicial ?? 'bom',
                etiquetaImpressa: !!codigo,
                criadoPor: parseId(req.usuario.id, 'usuarioId'),
            },
            include: { setorAtual: true },
        });

        if (duplicado) {
            await tx.item.updateMany({
                where: { id: { in: outrosComMesmoCodigo.map((i) => i.id) } },
                data: { patrimonioDuplicado: true },
            });
        }

        return novoItem;
    });

    const localItem = item.setorAtual ? ` em "${nomeCompletoSetor(item.setorAtual)}"` : '';

    registrarEvento({
        nivel: item.patrimonioDuplicado ? 'aviso' : 'sucesso',
        origem: req.origemCliente,
        acao: 'criar_item',
        mensagem: item.patrimonioDuplicado
            ? `${req.usuario.nome} cadastrou "${item.descricao}"${localItem} com etiqueta "${item.codigo}" já usada em outro item (patrimônio duplicado)`
            : `${req.usuario.nome} cadastrou o item "${item.descricao}"${localItem}`,
        usuarioId: req.usuario.id,
        usuarioNome: req.usuario.nome,
        rota: 'POST /itens',
    });

    res.status(201).json(item);
});

// PUT /itens/:id — edição de dados cadastrais (descrição/categoria).
// Exige conexão — não passa pela fila de eventos offline (ver
// decisão de arquitetura: sem mecanismo de resolução de conflito
// para esse tipo de edição).
const atualizar = asyncHandler(async (req, res) => {
    const { descricao, categoria, observacoes } = req.body;

    const item = await prisma.item.update({
        where: { id: parseId(req.params.id) },
        data: {
            ...(descricao !== undefined ? { descricao } : {}),
            ...(categoria !== undefined ? { categoria } : {}),
            ...(observacoes !== undefined ? { observacoes } : {}),
        },
        include: { setorAtual: true },
    });

    registrarEvento({
        nivel: 'sucesso',
        origem: req.origemCliente,
        acao: 'atualizar_item',
        mensagem: `${req.usuario.nome} editou o cadastro do item "${item.descricao}"${
            item.setorAtual ? ` (${nomeCompletoSetor(item.setorAtual)})` : ''
        }`,
        usuarioId: req.usuario.id,
        usuarioNome: req.usuario.nome,
        rota: `PUT /itens/${req.params.id}`,
    });

    res.json(item);
});

// POST /itens/:id/movimentar — registra mudança de setor e/ou
// situação pelo painel web (equivalente ao que o app mobile faz
// offline via fila de eventos, só que direto, já que o painel
// sempre está online). Gera um EventoMovimentacao normal, então
// entra no mesmo histórico e é compatível com a lógica de
// recomputo usada pela sincronização do app.
const registrarMovimentacao = asyncHandler(async (req, res) => {
    const { setorNovoId, situacaoNova, observacao } = req.body;
    const itemId = parseId(req.params.id);

    const item = await prisma.item.findUnique({ where: { id: itemId } });
    if (!item) {
        return res.status(404).json({ erro: 'Item não encontrado' });
    }

    if (setorNovoId === undefined && !situacaoNova) {
        return res.status(400).json({ erro: 'Informe setorNovoId e/ou situacaoNova' });
    }
    if (situacaoNova && !SITUACOES_VALIDAS.includes(situacaoNova)) {
        return res.status(400).json({ erro: 'Situação inválida' });
    }

    const setorNovoIdValido = setorNovoId ? parseId(setorNovoId, 'setorNovoId') : null;
    if (setorNovoIdValido) {
        const setor = await prisma.setor.findUnique({ where: { id: setorNovoIdValido } });
        if (!setor) {
            return res.status(400).json({ erro: 'Setor informado não existe' });
        }
    }

    await prisma.eventoMovimentacao.create({
        data: {
            uuidEvento: crypto.randomUUID(),
            itemId,
            usuarioId: parseId(req.usuario.id, 'usuarioId'),
            setorAnteriorId: item.setorAtualId,
            setorNovoId: setorNovoIdValido,
            situacaoAnterior: item.situacaoAtual,
            situacaoNova: situacaoNova ?? null,
            observacao: observacao ?? null,
            timestampEvento: new Date(),
        },
    });

    const atualizado = await prisma.item.update({
        where: { id: itemId },
        data: {
            ...(setorNovoId !== undefined ? { setorAtualId: setorNovoIdValido } : {}),
            ...(situacaoNova ? { situacaoAtual: situacaoNova } : {}),
        },
        include: { setorAtual: true },
    });

    registrarEvento({
        nivel: 'sucesso',
        origem: req.origemCliente,
        acao: 'movimentar_item',
        mensagem: `${req.usuario.nome} registrou movimentação do item "${item.descricao}"${
            atualizado.setorAtual ? ` → setor "${atualizado.setorAtual.nome}"` : ''
        }${situacaoNova ? ` (situação: ${situacaoNova})` : ''}`,
        usuarioId: req.usuario.id,
        usuarioNome: req.usuario.nome,
        rota: `POST /itens/${req.params.id}/movimentar`,
    });

    res.json(atualizado);
});

// DELETE /itens/:id — exclui o item (só admin; ver rota). Os
// eventos de movimentação e vínculos com lotes de etiqueta são
// removidos em cascata pelo próprio banco (onDelete: Cascade no
// schema), não precisa limpar manualmente.
const excluir = asyncHandler(async (req, res) => {
    const itemId = parseId(req.params.id);

    const item = await prisma.item.findUnique({ where: { id: itemId }, include: { setorAtual: true } });
    if (!item) {
        return res.status(404).json({ erro: 'Item não encontrado' });
    }

    await prisma.item.delete({ where: { id: itemId } });

    const localItem = item.setorAtual ? ` (estava em "${nomeCompletoSetor(item.setorAtual)}")` : '';

    registrarEvento({
        nivel: 'sucesso',
        origem: req.origemCliente,
        acao: 'excluir_item',
        mensagem: `${req.usuario.nome} excluiu o item "${item.descricao}"${item.codigo ? ` (código ${item.codigo})` : ''}${localItem}`,
        usuarioId: req.usuario.id,
        usuarioNome: req.usuario.nome,
        rota: `DELETE /itens/${req.params.id}`,
    });

    res.status(204).end();
});

// POST /itens/excluir-lote — exclui vários itens de uma vez (só
// admin; ver rota), pra não precisar entrar item por item quando dá
// pra selecionar uma leva direto na lista. Mesma cascata do excluir()
// de item único.
const excluirVarios = asyncHandler(async (req, res) => {
    const { itemIds } = req.body;

    if (!Array.isArray(itemIds) || itemIds.length === 0) {
        return res.status(400).json({ erro: 'Informe ao menos um item' });
    }

    const ids = itemIds.map((id) => parseId(id, 'itemId'));

    // Busca os itens ANTES de excluir — depois do delete não tem mais
    // como saber quais eram, e sem isso o log só dizia "excluiu N
    // itens", sem rastro de QUAIS (ruim pra auditoria de uma exclusão
    // em lote, que é justamente a mais arriscada de reverter).
    const itensParaExcluir = await prisma.item.findMany({
        where: { id: { in: ids } },
        include: { setorAtual: true },
    });

    const resultado = await prisma.item.deleteMany({ where: { id: { in: ids } } });

    const listaDetalhada = itensParaExcluir
        .map((i) => `#${i.id} — "${i.descricao}"${i.codigo ? ` (código ${i.codigo})` : ''}${i.setorAtual ? ` — ${nomeCompletoSetor(i.setorAtual)}` : ''}`)
        .join('\n');

    registrarEvento({
        nivel: 'sucesso',
        origem: req.origemCliente,
        acao: 'excluir_itens_lote',
        mensagem: `${req.usuario.nome} excluiu ${resultado.count} item(ns) em lote`,
        detalhes: listaDetalhada || null,
        usuarioId: req.usuario.id,
        usuarioNome: req.usuario.nome,
        rota: 'POST /itens/excluir-lote',
    });

    res.json({ excluidos: resultado.count });
});

// GET /itens/:id/csv — exporta o próprio item no mesmo formato usado
// na exportação de lote (codigo,descricao,setor), pra dar pra baixar
// de novo/reimprimir a etiqueta de um item avulso sem precisar gerar
// (ou achar) o lote inteiro em que ele entrou.
const exportarCsv = asyncHandler(async (req, res) => {
    let item = await prisma.item.findUnique({
        where: { id: parseId(req.params.id) },
        include: { setorAtual: true },
    });

    if (!item) {
        return res.status(404).json({ erro: 'Item não encontrado' });
    }

    // Item sem etiqueta física ainda e sem código: baixar o CSV É a
    // intenção de imprimir agora, então é aqui que o código é gerado
    // (ver comentário em criar(), acima). Precisa estar dentro de uma
    // transação — proximoNumeroDisponivel() usa um lock consultivo que
    // só protege contra concorrência enquanto a transação que o pegou
    // ainda não terminou (ver utils/codigoGerado.js).
    if (!item.codigo) {
        item = await prisma.$transaction(async (tx) => {
            const codigo = await proximoNumeroDisponivel(tx);
            return tx.item.update({
                where: { id: item.id },
                data: { codigo },
                include: { setorAtual: true },
            });
        });
    }

    const escapar = (v) => `"${String(v).replace(/"/g, '""')}"`;
    const linhas = [
        'codigo,descricao,setor',
        [escapar(item.codigo), escapar(item.descricao), escapar(item.setorAtual?.nome ?? '')].join(','),
    ];
    const csv = linhas.join('\n');

    // Mesmo encoding ANSI/Windows-1252 usado na exportação de lote —
    // ver comentário em lotes.controller.js#exportarCsv.
    const bufferLatin1 = Buffer.from(csv, 'latin1');

    res.setHeader('Content-Type', 'text/csv; charset=ISO-8859-1');
    res.setHeader('Content-Disposition', `attachment; filename="${item.codigo}.csv"`);
    res.send(bufferLatin1);
});

module.exports = {
    listar,
    exportarXlsx,
    sync,
    buscarPorCodigo,
    buscarPorId,
    listarHistorico,
    criar,
    atualizar,
    registrarMovimentacao,
    excluir,
    excluirVarios,
    exportarCsv,
};
