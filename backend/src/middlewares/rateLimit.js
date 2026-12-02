const rateLimit = require('express-rate-limit');

// Protege /auth/login de força bruta/credential stuffing — antes
// disso não existia NENHUM rate limiting no backend inteiro (ver
// auditoria QA — 02/12/2026). 20 tentativas a cada 15 minutos por IP
// é folgado o bastante pra um usuário real errando a senha algumas
// vezes, mas barra um script tentando muitas senhas em sequência.
const limiteLogin = rateLimit({
    windowMs: 15 * 60 * 1000,
    max: 20,
    standardHeaders: true,
    legacyHeaders: false,
    message: { erro: 'Muitas tentativas de login. Aguarde alguns minutos e tente novamente.' },
});

// Protege POST /logs — é a única rota semi-pública do sistema (aceita
// chamada sem token, ver logs.routes.js), então sem limite nenhum
// virava uma forma fácil de qualquer um na internet inundar a tabela
// logs_sistema, sem autenticação. 60 por minuto por IP é mais do que
// qualquer uso legítimo (painel/app relatando uma falha pontual)
// jamais precisaria.
const limiteLogsCliente = rateLimit({
    windowMs: 60 * 1000,
    max: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: { erro: 'Muitas requisições. Aguarde um instante.' },
});

module.exports = { limiteLogin, limiteLogsCliente };
