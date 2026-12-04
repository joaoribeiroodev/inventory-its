// Cliente HTTP simples (fetch nativo), montando a base URL a
// partir do que está salvo no banco local (editável na tela de
// Configurações).
//
// Fase 1 da reformulação do app mobile (ver
// docs/construcao_app_mobile.md §6): passa a falar com /api/v1 em vez
// de /api — contrato versionado, com os endpoints exclusivos de
// bootstrap/pull/push do app mobile (ver backend/openapi.v1.yaml).
// /setores, /lotes/pendentes e /lotes NÃO EXISTEM MAIS no backend
// (removidos na reformulação de 02/12/2026) — as chamadas antigas pra
// eles já estavam quebradas antes desta Fase 1 (ver histórico/log de
// erro em produção), não é uma funcionalidade que está sendo tirada
// agora.
import Constants from 'expo-constants';
import { getServerUrl, getToken, getOrCreateDeviceId } from '../database/queries';

// Fase 3 (doc §8): "detectar versão mínima e bloquear versões
// incompatíveis" + "permitir revogação de dispositivo no web" — os
// dois dependem do app mandar esses dois cabeçalhos em toda chamada
// autenticada (ver backend/src/middlewares/mobileContrato.js). A
// versão vem do app.json (campo "version"), nunca hardcoded aqui, pra
// nunca ficar desatualizada em relação ao build real.
const VERSAO_APP = Constants.expoConfig?.version ?? '0.0.0';

// Pub-sub simples pra avisar o resto do app (ver
// AtualizacaoContext.js) assim que qualquer chamada detectar que o
// servidor rejeitou por versão mínima (HTTP 426) — ver
// mobileContrato.js#verificarVersaoMinima no backend. Em vez de cada
// tela tratar isso individualmente com um toast genérico (doc §8:
// "bloquear versões incompatíveis" merece uma tela de bloqueio real,
// não um aviso que o operador pode ignorar), qualquer chamada em
// qualquer tela dispara esse evento global uma única vez.
const ouvintesVersaoDesatualizada = new Set();

export function onVersaoDesatualizada(listener) {
    ouvintesVersaoDesatualizada.add(listener);
    return () => ouvintesVersaoDesatualizada.delete(listener);
}

function notificarVersaoDesatualizada(versaoMinimaApp) {
    for (const listener of ouvintesVersaoDesatualizada) listener({ versaoAtual: VERSAO_APP, versaoMinimaApp });
}

// Reporta uma falha ao log central do sistema (ver tela de
// Monitoramento no painel web, admin). Fire-and-forget e silencioso:
// o app passa a maior parte do tempo com conectividade instável em
// campo (ver ConnectivityContext), então isso NUNCA pode travar nem
// lançar — se o próprio report falhar (sem conexão), simplesmente
// não é registrado agora.
async function reportarFalha(caminho, mensagem, status) {
    if (caminho === '/logs') return; // nunca reporta falha do próprio endpoint de log
    try {
        const baseUrl = await getServerUrl();
        const token = await getToken();
        await fetch(`${baseUrl}/api/logs`, {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'X-Origem-Cliente': 'app',
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: JSON.stringify({
                nivel: 'erro',
                origem: 'app',
                acao: 'requisicao_api',
                mensagem: `${caminho} — ${mensagem}`,
                rota: `app: ${caminho}`,
                detalhes: status ? `HTTP ${status}` : null,
            }),
        });
    } catch {
        // offline — ver comentário acima, desiste silenciosamente
    }
}

async function requisitar(caminho, opcoes = {}) {
    const baseUrl = await getServerUrl();
    const token = await getToken();
    const deviceId = await getOrCreateDeviceId();

    let resposta;
    try {
        resposta = await fetch(`${baseUrl}/api/v1${caminho}`, {
            ...opcoes,
            headers: {
                'Content-Type': 'application/json',
                'X-Origem-Cliente': 'app',
                'X-App-Version': VERSAO_APP,
                'X-Dispositivo-Id': deviceId,
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
                ...opcoes.headers,
            },
        });
    } catch (falhaDeRede) {
        // Sem conexão com o servidor configurado — não reporta isso ao
        // log remoto (seria inútil: é exatamente a falta de conexão que
        // impede o report de chegar), só sinaliza pra quem chamou.
        const erro = new Error('Não foi possível conectar ao servidor. Verifique a conexão ou o endereço configurado.');
        erro.semConexao = true;
        throw erro;
    }

    const dados = await resposta.json().catch(() => null);

    if (!resposta.ok) {
        const mensagem = dados?.erro || `Erro ${resposta.status}`;
        if (resposta.status !== 401) {
            reportarFalha(caminho, mensagem, resposta.status);
        }
        const erro = new Error(mensagem);
        erro.status = resposta.status;
        // Fase 3: 426 = versão desatualizada, 403 com dispositivo
        // revogado — ambos pedem uma ação clara (atualizar/logar de
        // novo), não um "tente de novo" genérico. A tela que chama
        // decide o que fazer com isso; aqui só sinalizamos o motivo.
        if (resposta.status === 426) {
            erro.versaoDesatualizada = true;
            notificarVersaoDesatualizada(dados?.versaoMinimaApp);
        }
        throw erro;
    }

    return dados;
}

// Upload multipart de uma foto (ver docs/construcao_app_mobile.md §7)
// — rota própria porque precisa de FormData, não JSON: o
// Content-Type (com boundary) é montado pelo próprio runtime do React
// Native a partir do FormData, então NUNCA setamos Content-Type na
// mão aqui (setar manualmente quebra o multipart, porque entraria sem
// o boundary correto).
async function enviarFotoMultipart(itemId, { uri, nome, tipoMime }, tipoFoto) {
    const baseUrl = await getServerUrl();
    const token = await getToken();
    const deviceId = await getOrCreateDeviceId();

    const formData = new FormData();
    formData.append('tipo', tipoFoto);
    formData.append('foto', { uri, name: nome ?? 'foto.jpg', type: tipoMime ?? 'image/jpeg' });

    let resposta;
    try {
        resposta = await fetch(`${baseUrl}/api/v1/itens/${itemId}/fotos`, {
            method: 'POST',
            headers: {
                'X-Origem-Cliente': 'app',
                'X-App-Version': VERSAO_APP,
                'X-Dispositivo-Id': deviceId,
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
            },
            body: formData,
        });
    } catch {
        const erro = new Error('Não foi possível enviar a foto — sem conexão com o servidor.');
        erro.semConexao = true;
        throw erro;
    }

    const dados = await resposta.json().catch(() => null);
    if (!resposta.ok) {
        const erro = new Error(dados?.erro || `Erro ${resposta.status} ao enviar foto`);
        erro.status = resposta.status;
        throw erro;
    }
    return dados;
}

// Health-check com timeout curto — usado pelo botão "Testar e
// reconectar" (lança erro se falhar) e pelo monitor de
// conectividade em segundo plano (usa a variante que não lança,
// abaixo). Não passa por /api nem exige token.
export async function testarConexao(baseUrlCandidata, timeoutMs = 4000) {
    const controlador = new AbortController();
    const timeout = setTimeout(() => controlador.abort(), timeoutMs);

    try {
        const resposta = await fetch(`${baseUrlCandidata}/health`, {
            method: 'GET',
            signal: controlador.signal,
        });
        if (!resposta.ok) throw new Error('Servidor não respondeu corretamente');
        return true;
    } finally {
        clearTimeout(timeout);
    }
}

// Mesma checagem, mas nunca lança — devolve true/false. É o que o
// monitor de conectividade usa continuamente em segundo plano, sem
// precisar de try/catch em todo lugar que chama.
export async function servidorEstaAlcancavel(timeoutMs = 4000) {
    try {
        const baseUrl = await getServerUrl();
        await testarConexao(baseUrl, timeoutMs);
        return true;
    } catch {
        return false;
    }
}

export const api = {
    // "identificador" pode ser o nome de usuário OU o email (ver
    // auth.controller.js no backend) — a pessoa não precisa lembrar
    // qual dos dois cadastrou.
    login: (identificador, senha) =>
        requisitar('/auth/login', { method: 'POST', body: JSON.stringify({ identificador, senha }) }),

    // Estado inicial completo (ver docs/construcao_app_mobile.md §6.1)
    // — substitui as antigas buscarItensParaSync()/buscarSetores().
    bootstrap: () => requisitar('/mobile/bootstrap'),

    // Pull incremental por cursor opaco, emitido pelo próprio servidor
    // (ver §6.2) — nunca construído a partir da hora do aparelho.
    sincronizarCursor: (cursor) => requisitar(`/mobile/sync${cursor ? `?cursor=${encodeURIComponent(cursor)}` : ''}`),

    // Push idempotente de operações feitas offline (ver §6.3) —
    // substitui o antigo sincronizarEventos()/POST /eventos/sync.
    enviarOperacoes: (dispositivoIdentificador, operacoes) =>
        requisitar('/mobile/operations', {
            method: 'POST',
            body: JSON.stringify({ dispositivoIdentificador, operacoes }),
        }),

    buscarHistoricoItem: (id) => requisitar(`/itens/${id}/eventos`),
    criarItem: (dados) => requisitar('/itens', { method: 'POST', body: JSON.stringify(dados) }),
    atualizarItem: (id, dados) =>
        requisitar(`/itens/${id}`, { method: 'PUT', body: JSON.stringify(dados) }),
    // Movimentação ONLINE (equivalente à operação MOVIMENTACAO offline,
    // mas direta — usada quando o app está conectado e não precisa
    // passar pela fila; ver POST /itens/:id/movimentar no backend).
    movimentarItem: (id, dados) =>
        requisitar(`/itens/${id}/movimentar`, { method: 'POST', body: JSON.stringify(dados) }),

    // tipoFoto: "cadastro" ou "confirmacao" (ver model Foto no backend).
    enviarFoto: (itemId, arquivo, tipoFoto) => enviarFotoMultipart(itemId, arquivo, tipoFoto),

    buscarItemCompleto: (id) => requisitar(`/itens/${id}`),

    // Fase 3 (doc §4.1/§10): campanha(s) aberta(s) em que o usuário
    // logado está na equipe, com progresso e fila de pendentes.
    minhaCampanhaAtual: () => requisitar('/mobile/campanha-atual'),
};
