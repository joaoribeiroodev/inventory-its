const { verificarToken } = require('../utils/jwt');
const prisma = require('../lib/prisma');

// Achado de auditoria 04/12/2026 (P1): o papel/departamentos/ativo
// ficavam congelados dentro do JWT por até 30 dias (ver utils/jwt.js)
// — desativar uma conta ou mudar o papel/departamento dela pelo
// painel não tinha efeito nenhum enquanto o token antigo não
// expirasse. Em vez de reescrever toda a autenticação pra
// refresh-token/revogação de sessão (trabalho grande), revalidamos o
// estado ATUAL do usuário no banco a cada requisição autenticada — e
// cacheamos por poucos segundos (CACHE_TTL_MS) pra não virar uma
// query extra em toda chamada da API.
const CACHE_TTL_MS = 5000;
const cacheEstadoUsuario = new Map(); // usuarioId (string) -> { dados, expiraEm }

async function buscarEstadoAtual(usuarioId) {
    const agora = Date.now();
    const emCache = cacheEstadoUsuario.get(usuarioId);
    if (emCache && emCache.expiraEm > agora) {
        return emCache.dados;
    }

    const usuario = await prisma.usuario.findUnique({
        where: { id: BigInt(usuarioId) },
        select: {
            ativo: true,
            papel: true,
            terminal: true,
            departamentos: { select: { departamentoId: true } },
        },
    });

    const dados = usuario
        ? {
              ativo: usuario.ativo,
              papel: usuario.papel,
              // Igual papel/departamentoIds acima: revalidado do banco a
              // cada request (ver achado de auditoria 04/12/2026 nesse
              // mesmo arquivo), não de uma claim antiga do token — usado
              // pela restrição de terminal do operador (ver
              // utils/escopoAcesso.js#podeOperarTerminal).
              terminal: usuario.terminal,
              departamentoIds: usuario.departamentos.map((d) => d.departamentoId.toString()),
          }
        : null;

    cacheEstadoUsuario.set(usuarioId, { dados, expiraEm: agora + CACHE_TTL_MS });
    return dados;
}

// Exige um token JWT válido no header Authorization: Bearer <token>
async function autenticar(req, res, next) {
    const authHeader = req.headers.authorization;

    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return res.status(401).json({ erro: 'Token não informado' });
    }

    const token = authHeader.substring('Bearer '.length);

    let payload;
    try {
        payload = verificarToken(token);
    } catch (err) {
        return res.status(401).json({ erro: 'Token inválido ou expirado' });
    }

    try {
        const estadoAtual = await buscarEstadoAtual(payload.sub);
        if (!estadoAtual) {
            return res.status(401).json({ erro: 'Usuário não encontrado' });
        }
        if (!estadoAtual.ativo) {
            return res.status(401).json({ erro: 'Conta desativada' });
        }

        req.usuario = {
            id: payload.sub,
            // papel/departamentos vêm do banco (revalidados agora), não
            // da claim do token — uma mudança de papel ou de
            // departamento feita no painel vale em até CACHE_TTL_MS,
            // não em até 30 dias.
            papel: estadoAtual.papel,
            nome: payload.nome,
            terminal: estadoAtual.terminal,
            departamentoIds: estadoAtual.departamentoIds,
        };
        next();
    } catch (err) {
        next(err);
    }
}

// Variante "opcional" de autenticar(): se vier um token válido,
// preenche req.usuario normalmente; se não vier nenhum (ou vier
// inválido/expirado), segue sem erro com req.usuario undefined.
// Usada em rotas que aceitam tanto chamadas autenticadas quanto
// anônimas — ex: POST /logs, que o app/painel pode chamar para
// relatar um erro mesmo antes de completar o login (ex: falha de
// conexão na própria tela de login). Não revalida no banco (é
// best-effort, só pra rotular o log) — se o token for válido mas a
// conta tiver sido desativada nesse meio tempo, ainda assim rotula o
// evento; não é uma rota que concede acesso a nada sensível.
function autenticarOpcional(req, res, next) {
    const authHeader = req.headers.authorization;
    if (!authHeader || !authHeader.startsWith('Bearer ')) {
        return next();
    }

    try {
        const payload = verificarToken(authHeader.substring('Bearer '.length));
        req.usuario = {
            id: payload.sub,
            papel: payload.papel,
            nome: payload.nome,
            departamentoIds: payload.departamentoIds ?? [],
        };
    } catch {
        // token presente mas inválido/expirado — segue como anônimo
        // em vez de bloquear o relato do evento
    }
    next();
}

// Restringe uma rota a determinados papéis.
// Uso: autorizar('admin'), autorizar('admin', 'cadastrador')
function autorizar(...papeisPermitidos) {
    return function (req, res, next) {
        if (!req.usuario) {
            return res.status(401).json({ erro: 'Não autenticado' });
        }
        if (!papeisPermitidos.includes(req.usuario.papel)) {
            return res.status(403).json({ erro: 'Sem permissão para esta ação' });
        }
        next();
    };
}

module.exports = { autenticar, autenticarOpcional, autorizar };
