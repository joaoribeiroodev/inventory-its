// BigInt não é serializável por padrão pelo JSON.stringify.
// Como IDs no MySQL/Prisma são BigInt, convertemos globalmente
// para string na resposta (evita ter que fazer isso item a item
// em cada controller).
BigInt.prototype.toJSON = function () {
    return this.toString();
};

const path = require('path');
const express = require('express');
const cors = require('cors');
const routes = require('./routes');
const routesV1 = require('./routes/v1');
const { errorHandler } = require('./middlewares/errorHandler');
const { PASTA_UPLOADS } = require('./utils/uploadFotos');
const { assinaturaValida } = require('./utils/assinaturaFoto');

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

// Fotos de cadastro/confirmação (ver fotos.controller.js). Achado de
// auditoria 04/12/2026: isso era express.static puro, sem
// autenticação nenhuma — qualquer um com a URL (fácil de enumerar)
// abria a foto de item de qualquer departamento, logado ou não.
//
// Uma tag <img> não manda header Authorization, então a rota não pode
// exigir Bearer token como as outras — em vez disso, exige uma
// assinatura (HMAC) + validade curta embutidas na própria URL (ver
// utils/assinaturaFoto.js), geradas pela API só depois de checar
// podeOperarDepartamento (ver itens.controller.js e
// fotos.controller.js). Um link sem assinatura válida ou expirado
// nunca serve o arquivo, mesmo sabendo o nome exato.
app.get('/uploads/:nomeArquivo', (req, res) => {
    const nomeArquivo = path.basename(req.params.nomeArquivo); // nunca confiar no param cru (path traversal)
    const { exp, sig } = req.query;

    if (!assinaturaValida(nomeArquivo, exp, sig)) {
        return res.status(403).json({ erro: 'Link da foto inválido ou expirado' });
    }

    res.sendFile(path.join(PASTA_UPLOADS, nomeArquivo), (err) => {
        if (err && !res.headersSent) {
            res.status(404).json({ erro: 'Foto não encontrada' });
        }
    });
});

// Fase 1 da reformulação do app mobile (ver
// docs/construcao_app_mobile.md §6 e routes/v1/index.js) — contrato
// versionado, sem mudar nada do /api clássico que o painel web já usa.
//
// IMPORTANTE: precisa ser montado ANTES de "/api" — o Express casa
// "/api" com qualquer sub-caminho, incluindo "/api/v1/...", então se
// "/api" viesse primeiro ele capturaria as chamadas de /api/v1 (e
// caía no router.use(autenticar) de fotos.routes.js, montado em "/"
// dentro de routes/index.js, rejeitando com "Token não informado"
// antes mesmo de chegar nas rotas de v1 de verdade).
app.use('/api/v1', routesV1);

app.use('/api', routes);

app.use(errorHandler);

module.exports = app;
