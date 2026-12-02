const prisma = require('../lib/prisma');
const { asyncHandler } = require('../utils/asyncHandler');
const { parseId } = require('../utils/parseId');
const { registrarEvento } = require('../utils/logger');
const { rotuloTerminal, nomeCompletoSetor, ROTULOS_TERMINAL } = require('../utils/terminal');

// Deriva da mesma fonte usada pro rótulo (ver utils/terminal.js), pra
// nunca mais ficar desatualizado quando um terminal novo for
// adicionado ao enum (aconteceu com "ferry_boat" — essa lista tinha
// ficado com só os dois primeiros valores, e criar/editar um setor de
// embarcação pelo painel dava 400 "Terminal inválido").
const TERMINAIS_VALIDOS = Object.keys(ROTULOS_TERMINAL);

function comNomeCompleto(setor) {
    return { ...setor, nomeCompleto: nomeCompletoSetor(setor) };
}

const listar = asyncHandler(async (req, res) => {
    const setores = await prisma.setor.findMany({ orderBy: [{ terminal: 'asc' }, { nome: 'asc' }] });
    res.json(setores.map(comNomeCompleto));
});

const criar = asyncHandler(async (req, res) => {
    const { terminal, nome, descricao } = req.body;
    if (!nome) return res.status(400).json({ erro: 'Nome é obrigatório' });
    if (!terminal || !TERMINAIS_VALIDOS.includes(terminal)) {
        return res.status(400).json({
            erro: `Terminal é obrigatório (${TERMINAIS_VALIDOS.map(rotuloTerminal).join(', ')})`,
        });
    }

    const setor = await prisma.setor.create({ data: { terminal, nome, descricao: descricao ?? null } });

    registrarEvento({
        nivel: 'sucesso',
        origem: req.origemCliente,
        acao: 'criar_setor',
        mensagem: `${req.usuario.nome} cadastrou o setor "${rotuloTerminal(terminal)} — ${setor.nome}"`,
        usuarioId: req.usuario.id,
        usuarioNome: req.usuario.nome,
        rota: 'POST /setores',
    });

    res.status(201).json(comNomeCompleto(setor));
});

const atualizar = asyncHandler(async (req, res) => {
    const { terminal, nome, descricao, ativo } = req.body;

    if (terminal !== undefined && !TERMINAIS_VALIDOS.includes(terminal)) {
        return res.status(400).json({ erro: 'Terminal inválido' });
    }

    const setor = await prisma.setor.update({
        where: { id: parseId(req.params.id) },
        data: {
            ...(terminal !== undefined ? { terminal } : {}),
            ...(nome !== undefined ? { nome } : {}),
            ...(descricao !== undefined ? { descricao } : {}),
            ...(ativo !== undefined ? { ativo } : {}),
        },
    });

    registrarEvento({
        nivel: 'sucesso',
        origem: req.origemCliente,
        acao: 'atualizar_setor',
        mensagem: `${req.usuario.nome} atualizou o setor "${rotuloTerminal(setor.terminal)} — ${setor.nome}"`,
        usuarioId: req.usuario.id,
        usuarioNome: req.usuario.nome,
        rota: `PUT /setores/${req.params.id}`,
    });

    res.json(comNomeCompleto(setor));
});

// DELETE /setores/:id — só admin (ver rota). Recusa excluir um setor
// que ainda tem item alocado nele, pra não "sumir" com a localização
// de um bem sem ninguém perceber — a pessoa precisa mover os itens
// pra outro setor antes (ou editar/inativar o setor, se é só pra
// parar de usar, sem apagar o histórico).
const excluir = asyncHandler(async (req, res) => {
    const setorId = parseId(req.params.id);

    const setor = await prisma.setor.findUnique({ where: { id: setorId } });
    if (!setor) {
        return res.status(404).json({ erro: 'Setor não encontrado' });
    }

    const itensNoSetor = await prisma.item.count({ where: { setorAtualId: setorId } });
    if (itensNoSetor > 0) {
        const mensagem = `Esse setor ainda tem ${itensNoSetor} item(ns) alocado(s) nele. Mova os itens para outro setor antes de excluir.`;
        registrarEvento({
            nivel: 'erro',
            origem: req.origemCliente,
            acao: 'excluir_setor',
            mensagem: `Falha ao excluir o setor "${nomeCompletoSetor(setor)}": ${mensagem}`,
            usuarioId: req.usuario.id,
            usuarioNome: req.usuario.nome,
            rota: `DELETE /setores/${req.params.id}`,
        });
        return res.status(400).json({ erro: mensagem });
    }

    // Histórico de movimentação que referencia esse setor (origem ou
    // destino de algum evento passado) fica preservado — só perde a
    // referência ao setor em si (setorAnteriorId/setorNovoId viram
    // null), que é o comportamento padrão da relação opcional.
    await prisma.setor.delete({ where: { id: setorId } });

    registrarEvento({
        nivel: 'sucesso',
        origem: req.origemCliente,
        acao: 'excluir_setor',
        mensagem: `${req.usuario.nome} excluiu o setor "${nomeCompletoSetor(setor)}"`,
        usuarioId: req.usuario.id,
        usuarioNome: req.usuario.nome,
        rota: `DELETE /setores/${req.params.id}`,
    });

    res.status(204).end();
});

module.exports = { listar, criar, atualizar, excluir };
