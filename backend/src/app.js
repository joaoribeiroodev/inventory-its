// BigInt não é serializável por padrão pelo JSON.stringify.
// Como IDs no MySQL/Prisma são BigInt, convertemos globalmente
// para string na resposta (evita ter que fazer isso item a item
// em cada controller).
BigInt.prototype.toJSON = function () {
    return this.toString();
};

const express = require('express');
const cors = require('cors');
const routes = require('./routes');
const { errorHandler } = require('./middlewares/errorHandler');
const { PASTA_UPLOADS } = require('./utils/uploadFotos');

const app = express();

// Lista de origens permitidas pro painel web, via variável de
// ambiente (CORS_ORIGINS="https://painel.exemplo.com,http://localhost:3000").
// Sem essa variável configurada, mantém o comportamento antigo
// (qualquer origem) só por segurança/compatibilidade — mas isso
// precisa ser configurado em produção (ver DEPLOY.md): hoje qualquer
// site na internet pode chamar a API a partir do navegador de
// alguém, inclusive o endpoint público POST /logs (ver
// auditoria QA — 02/12/2026). O app mobile nativo não é afetado por
// CORS de jeito nenhum (CORS é regra de navegador).
const origensPermitidas = (process.env.CORS_ORIGINS || '')
    .split(',')
    .map((origem) => origem.trim())
    .filter(Boolean);

app.use(cors(origensPermitidas.length > 0 ? { origin: origensPermitidas } : {}));
app.use(express.json());

// O painel web e o app mobile mandam esse header em toda chamada
// (ver services/api.js dos dois) pra identificar de onde veio a
// requisição — usado só para rotular os eventos gravados no log do
// sistema (ver utils/logger.js), nunca pra lógica de negócio.
// 'backend' cobre o caso de algo gerado pelo próprio servidor (ex:
// seed, scripts) sem passar por essa camada HTTP.
app.use((req, res, next) => {
    const origem = req.headers['x-origem-cliente'];
    req.origemCliente = origem === 'web' || origem === 'app' ? origem : 'backend';
    next();
});

app.get('/health', (req, res) => res.json({ status: 'ok' }));

// Fotos de cadastro/confirmação (ver fotos.controller.js) — servidas
// como arquivo estático direto, sem passar pela API/autenticação:
// são imagens de equipamento, não dado sensível, e isso evita ter
// que proxyar binário grande pela API em toda visualização.
app.use('/uploads', express.static(PASTA_UPLOADS));

app.use('/api', routes);

app.use(errorHandler);

module.exports = app;
