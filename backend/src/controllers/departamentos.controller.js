const prisma = require('../lib/prisma');
const { asyncHandler } = require('../utils/asyncHandler');
const { parseId } = require('../utils/parseId');
const { registrarEvento } = require('../utils/logger');
const { temVisaoGlobal, departamentosDoUsuario } = require('../utils/escopoAcesso');

// Reformulação 02/12/2026: "departamento" substitui "setor" como
// dono do controle de acesso (quem vê o quê), separado da
// localização física do item (agora um texto livre em Item —
// ver schema.prisma). Diferente de Setor, não tem mais "terminal"
// embutido — é só nome + ativo.

// GET /departamentos — só admin vê todos; os demais papéis (gerência
// incluída) só veem os departamentos aos quais têm acesso (ver
// usuarios_departamentos / escopoAcesso.js), porque é essa lista
// que alimenta os seletores de "qual departamento" nas telas deles.
const listar = asyncHandler(async (req, res) => {
    const where = temVisaoGlobal(req.usuario)
        ? {}
        : { id: { in: departamentosDoUsuario(req.usuario).map((id) => BigInt(id)) } };

    const departamentos = await prisma.departamento.findMany({
        where,
        orderBy: { nome: 'asc' },
    });
    res.json(departamentos);
});

const criar = asyncHandler(async (req, res) => {
    const { nome } = req.body;
    if (!nome) return res.status(400).json({ erro: 'Nome é obrigatório' });

    let departamento;
    try {
        departamento = await prisma.departamento.create({ data: { nome: nome.trim() } });
    } catch (err) {
        if (err.code === 'P2002') {
            return res.status(409).json({ erro: 'Já existe um departamento com esse nome' });
        }
        throw err;
    }

    registrarEvento({
        nivel: 'sucesso',
        origem: req.origemCliente,
        acao: 'criar_departamento',
        mensagem: `${req.usuario.nome} cadastrou o departamento "${departamento.nome}"`,
        usuarioId: req.usuario.id,
        usuarioNome: req.usuario.nome,
        rota: 'POST /departamentos',
    });

    res.status(201).json(departamento);
});

const atualizar = asyncHandler(async (req, res) => {
    const { nome, ativo } = req.body;

    let departamento;
    try {
        departamento = await prisma.departamento.update({
            where: { id: parseId(req.params.id) },
            data: {
                ...(nome !== undefined ? { nome: nome.trim() } : {}),
                ...(ativo !== undefined ? { ativo } : {}),
            },
        });
    } catch (err) {
        if (err.code === 'P2002') {
            return res.status(409).json({ erro: 'Já existe um departamento com esse nome' });
        }
        throw err;
    }

    registrarEvento({
        nivel: 'sucesso',
        origem: req.origemCliente,
        acao: 'atualizar_departamento',
        mensagem: `${req.usuario.nome} atualizou o departamento "${departamento.nome}"`,
        usuarioId: req.usuario.id,
        usuarioNome: req.usuario.nome,
        rota: `PUT /departamentos/${req.params.id}`,
    });

    res.json(departamento);
});

// DELETE /departamentos/:id — só admin (ver rota). Recusa excluir um
// departamento que ainda tem item cadastrado nele, mesma lógica que
// existia pra setor.
const excluir = asyncHandler(async (req, res) => {
    const departamentoId = parseId(req.params.id);

    const departamento = await prisma.departamento.findUnique({ where: { id: departamentoId } });
    if (!departamento) {
        return res.status(404).json({ erro: 'Departamento não encontrado' });
    }

    const itensNoDepartamento = await prisma.item.count({ where: { departamentoId } });
    if (itensNoDepartamento > 0) {
        const mensagem = `Esse departamento ainda tem ${itensNoDepartamento} item(ns) cadastrado(s) nele. Mova os itens para outro departamento antes de excluir.`;
        registrarEvento({
            nivel: 'erro',
            origem: req.origemCliente,
            acao: 'excluir_departamento',
            mensagem: `Falha ao excluir o departamento "${departamento.nome}": ${mensagem}`,
            usuarioId: req.usuario.id,
            usuarioNome: req.usuario.nome,
            rota: `DELETE /departamentos/${req.params.id}`,
        });
        return res.status(400).json({ erro: mensagem });
    }

    await prisma.departamento.delete({ where: { id: departamentoId } });

    registrarEvento({
        nivel: 'sucesso',
        origem: req.origemCliente,
        acao: 'excluir_departamento',
        mensagem: `${req.usuario.nome} excluiu o departamento "${departamento.nome}"`,
        usuarioId: req.usuario.id,
        usuarioNome: req.usuario.nome,
        rota: `DELETE /departamentos/${req.params.id}`,
    });

    res.status(204).end();
});

module.exports = { listar, criar, atualizar, excluir };
