// Fase 3 do app mobile (doc §8: "permitir revogação de dispositivo no
// web"). Dispositivo é criado implicitamente pelo próprio app na
// primeira sincronização (ver mobile.controller.js#operations) — este
// controller só lista e revoga, nunca cria.
const prisma = require('../lib/prisma');
const { asyncHandler } = require('../utils/asyncHandler');
const { parseId } = require('../utils/parseId');
const { registrarEvento } = require('../utils/logger');
const { temVisaoGlobal, departamentosDoUsuario } = require('../utils/escopoAcesso');

// GET /dispositivos — admin vê todos; gerência/supervisor só os
// dispositivos de usuários que compartilham ao menos um departamento
// com eles (não existe "dispositivo de departamento" propriamente —
// o vínculo é por usuário dono do dispositivo).
const listar = asyncHandler(async (req, res) => {
    const where = temVisaoGlobal(req.usuario)
        ? {}
        : {
              usuario: {
                  departamentos: { some: { departamentoId: { in: departamentosDoUsuario(req.usuario).map((id) => BigInt(id)) } } },
              },
          };

    const dispositivos = await prisma.dispositivo.findMany({
        where,
        include: { usuario: { select: { id: true, nome: true } } },
        orderBy: { ultimaSincronizacaoEm: 'desc' },
    });

    res.json(
        dispositivos.map((d) => ({
            id: d.id.toString(),
            identificador: d.identificador,
            apelido: d.apelido,
            usuario: { id: d.usuario.id.toString(), nome: d.usuario.nome },
            ultimaSincronizacaoEm: d.ultimaSincronizacaoEm,
            criadoEm: d.criadoEm,
            revogadoEm: d.revogadoEm,
        }))
    );
});

// POST /dispositivos/:id/revogar — restrito a admin/gerencia (ver
// rotas). Idempotente: revogar de novo um já revogado não é erro.
const revogar = asyncHandler(async (req, res) => {
    const id = parseId(req.params.id);
    const dispositivo = await prisma.dispositivo.findUnique({ where: { id }, include: { usuario: true } });
    if (!dispositivo) return res.status(404).json({ erro: 'Dispositivo não encontrado' });

    if (!temVisaoGlobal(req.usuario)) {
        const compartilhaDepartamento = await prisma.usuarioDepartamento.findFirst({
            where: {
                usuarioId: dispositivo.usuarioId,
                departamentoId: { in: departamentosDoUsuario(req.usuario).map((idStr) => BigInt(idStr)) },
            },
        });
        if (!compartilhaDepartamento) return res.status(403).json({ erro: 'Sem acesso a este dispositivo' });
    }

    await prisma.dispositivo.update({
        where: { id },
        data: { revogadoEm: new Date(), revogadoPor: BigInt(req.usuario.id) },
    });

    registrarEvento({
        nivel: 'aviso',
        origem: req.origemCliente,
        acao: 'revogar_dispositivo',
        mensagem: `${req.usuario.nome} revogou o dispositivo "${dispositivo.identificador}" de ${dispositivo.usuario.nome}`,
        usuarioId: req.usuario.id,
        usuarioNome: req.usuario.nome,
        rota: `POST /dispositivos/${req.params.id}/revogar`,
    });

    res.json({ status: 'revogado' });
});

module.exports = { listar, revogar };
