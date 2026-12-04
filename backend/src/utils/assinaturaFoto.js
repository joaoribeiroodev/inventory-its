// Achado de auditoria 04/12/2026: /uploads era servido como
// express.static puro, sem autenticação nenhuma — qualquer pessoa com
// a URL (que nem é difícil de adivinhar/enumerar, já que é só
// timestamp+hex) conseguia abrir a foto de um item de qualquer
// departamento, mesmo sem login.
//
// Um <img src="..."> não manda header Authorization, então não dá pra
// exigir Bearer token nessa rota como nas outras — a solução padrão
// pra isso é URL assinada e com validade curta: o caminho só é válido
// se vier com uma assinatura (HMAC) que só o próprio backend consegue
// gerar, calculada sobre o nome do arquivo + um timestamp de
// expiração. A checagem de permissão (podeOperarDepartamento) já
// aconteceu ANTES, no momento em que a API monta a resposta que
// inclui essa URL (ver itens.controller.js e fotos.controller.js) —
// a assinatura só garante que o link não pode ser reaproveitado pra
// sempre nem forjado por fora.
const crypto = require('crypto');
const path = require('path');

const SEGREDO = process.env.JWT_SECRET;
const VALIDADE_MS = 60 * 60 * 1000; // 1h — folga de sobra pra uma tela aberta; recalculado a cada resposta da API, não precisa durar mais que isso

function assinar(nomeArquivo, exp) {
    return crypto.createHmac('sha256', SEGREDO).update(`${nomeArquivo}.${exp}`).digest('hex');
}

// Recebe o caminho cru salvo no banco (ex: "/uploads/123-abc.jpg") e
// devolve a versão assinada e com prazo de validade pra mandar ao
// cliente. Nunca persistir o resultado — ele expira.
function assinarUrlFoto(urlRelativa) {
    if (!urlRelativa) return urlRelativa;
    const nomeArquivo = path.basename(urlRelativa);
    const exp = Date.now() + VALIDADE_MS;
    const sig = assinar(nomeArquivo, exp);
    return `/uploads/${nomeArquivo}?exp=${exp}&sig=${sig}`;
}

// Usado pela rota que serve o arquivo (ver app.js) pra conferir se
// exp/sig batem com o que o servidor teria gerado e se ainda não
// expirou. Comparação em tempo constante pra não vazar a assinatura
// certa por diferença de tempo de resposta (timing attack).
function assinaturaValida(nomeArquivo, exp, sig) {
    if (!exp || !sig) return false;
    const expNum = Number(exp);
    if (!Number.isFinite(expNum) || Date.now() > expNum) return false;

    const esperado = assinar(nomeArquivo, expNum);
    const bufRecebido = Buffer.from(String(sig));
    const bufEsperado = Buffer.from(esperado);
    if (bufRecebido.length !== bufEsperado.length) return false;
    return crypto.timingSafeEqual(bufRecebido, bufEsperado);
}

module.exports = { assinarUrlFoto, assinaturaValida };
