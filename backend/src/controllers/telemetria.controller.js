// Fase 3 (doc §8: "telemetria sem dados sensíveis"). Só leitura —
// quem escreve é mobile.controller.js#operations, a cada sincronização.
const prisma = require('../lib/prisma');
const { asyncHandler } = require('../utils/asyncHandler');

// GET /telemetria — últimos N registros + um resumo agregado simples
// (taxa de sucesso, duração média). Restrito a admin (ver rota) —
// é dado operacional de infraestrutura, não de um departamento.
const listar = asyncHandler(async (req, res) => {
    const limite = Math.min(Number.parseInt(req.query.limit, 10) || 200, 1000);

    const registros = await prisma.telemetriaMobile.findMany({
        orderBy: { criadoEm: 'desc' },
        take: limite,
    });

    const totalOperacoes = registros.reduce((soma, r) => soma + r.totalOperacoes, 0);
    const totalAplicadas = registros.reduce((soma, r) => soma + r.aplicadas, 0);
    const duracaoMedia = registros.length > 0
        ? Math.round(registros.reduce((soma, r) => soma + r.duracaoMs, 0) / registros.length)
        : 0;
    const versoes = [...new Set(registros.map((r) => r.appVersion).filter(Boolean))];

    res.json({
        resumo: {
            totalSincronizacoes: registros.length,
            totalOperacoes,
            totalAplicadas,
            taxaSucesso: totalOperacoes > 0 ? Math.round((totalAplicadas / totalOperacoes) * 100) : null,
            duracaoMediaMs: duracaoMedia,
            versoesEmUso: versoes,
        },
        registros: registros.map((r) => ({
            id: r.id.toString(),
            dispositivoId: r.dispositivoId?.toString() ?? null,
            appVersion: r.appVersion,
            totalOperacoes: r.totalOperacoes,
            aplicadas: r.aplicadas,
            conflitos: r.conflitos,
            rejeitadas: r.rejeitadas,
            duracaoMs: r.duracaoMs,
            criadoEm: r.criadoEm,
        })),
    });
});

module.exports = { listar };
