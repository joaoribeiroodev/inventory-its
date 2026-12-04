// Fase 3 do app mobile (doc §8): "detectar versão mínima e bloquear
// versões incompatíveis" + "permitir revogação de dispositivo no
// web". Os dois já tinham a base pronta (VERSAO_MINIMA_APP publicada
// no bootstrap desde a Fase 1; identificador de dispositivo já
// existia em toda chamada de /operations) — faltava aplicar de fato.
//
// Os dois cabeçalhos são opcionais de propósito: um cliente mais
// antigo (ou o próprio painel web, que não chama essas rotas) que
// ainda não manda X-App-Version/X-Dispositivo-Id simplesmente não é
// bloqueado por essa checagem — evita travar o app em produção antes
// dele ser atualizado pra mandar os headers novos.
const prisma = require('../lib/prisma');

function compararVersoes(a, b) {
    const pa = String(a).split('.').map((n) => Number.parseInt(n, 10) || 0);
    const pb = String(b).split('.').map((n) => Number.parseInt(n, 10) || 0);
    for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
        const diff = (pa[i] ?? 0) - (pb[i] ?? 0);
        if (diff !== 0) return diff;
    }
    return 0;
}

function verificarVersaoMinima(versaoMinima) {
    return function (req, res, next) {
        const versaoApp = req.headers['x-app-version'];
        if (!versaoApp) return next(); // cliente antigo — ver comentário acima

        if (compararVersoes(versaoApp, versaoMinima) < 0) {
            return res.status(426).json({
                erro: `Versão do app desatualizada (${versaoApp}) — atualize para a versão ${versaoMinima} ou mais nova para continuar sincronizando`,
                versaoMinimaApp: versaoMinima,
            });
        }
        next();
    };
}

async function verificarDispositivoRevogado(req, res, next) {
    const identificador = req.headers['x-dispositivo-id'];
    if (!identificador) return next(); // ver comentário acima

    try {
        const dispositivo = await prisma.dispositivo.findUnique({
            where: { identificador: String(identificador) },
            select: { revogadoEm: true },
        });
        if (dispositivo?.revogadoEm) {
            return res.status(403).json({ erro: 'Este dispositivo foi revogado — faça login novamente em um dispositivo autorizado' });
        }
        next();
    } catch (err) {
        next(err);
    }
}

module.exports = { compararVersoes, verificarVersaoMinima, verificarDispositivoRevogado };
