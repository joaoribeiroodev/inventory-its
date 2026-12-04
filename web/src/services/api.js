// Cliente HTTP do painel. Diferente do app mobile, aqui a URL da
// API é fixa (definida em build-time via NEXT_PUBLIC_API_URL) —
// o painel roda sempre no mesmo servidor, não precisa de tela de
// configuração de endereço.

const BASE_URL = process.env.NEXT_PUBLIC_API_URL;

function getToken() {
    if (typeof window === 'undefined') return null;
    return localStorage.getItem('auth_token');
}

// Mensagem amigável para quando a requisição nem chega a ter uma
// resposta do servidor (rede caiu, servidor fora do ar) — o erro
// nativo do fetch ("Failed to fetch") não diz nada útil pra quem tá
// usando o painel.
function mensagemDeFalhaDeRede() {
    return 'Não foi possível conectar ao servidor. Verifique sua internet/rede e tente novamente.';
}

// Reporta uma falha ao log central do sistema (ver tela de
// Monitoramento, admin). Fire-and-forget: nunca lança, nunca atrasa
// a resposta pra quem está usando o painel — se esse report falhar
// (ex: o próprio problema É a conexão), simplesmente não é
// registrado, sem gerar um loop de erro sobre erro.
function reportarFalha(caminho, mensagem, status) {
    if (caminho === '/logs') return; // nunca reporta falha do próprio endpoint de log
    const token = getToken();
    fetch(`${BASE_URL}/api/logs`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'X-Origem-Cliente': 'web',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({
            nivel: 'erro',
            origem: 'web',
            acao: 'requisicao_api',
            mensagem: `${caminho} — ${mensagem}`,
            rota: `cliente web: ${caminho}`,
            detalhes: status ? `HTTP ${status}` : null,
        }),
    }).catch(() => {});
}

async function requisitar(caminho, opcoes = {}) {
    const token = getToken();

    let resposta;
    try {
        resposta = await fetch(`${BASE_URL}/api${caminho}`, {
            ...opcoes,
            headers: {
                // Upload multipart (FormData) não pode ter Content-Type
                // fixado manualmente — o navegador precisa gerar o
                // boundary sozinho.
                ...(opcoes.body instanceof FormData ? {} : { 'Content-Type': 'application/json' }),
                'X-Origem-Cliente': 'web',
                ...(token ? { Authorization: `Bearer ${token}` } : {}),
                ...opcoes.headers,
            },
        });
    } catch (falhaDeRede) {
        const mensagem = mensagemDeFalhaDeRede();
        reportarFalha(caminho, falhaDeRede.message || mensagem);
        const erro = new Error(mensagem);
        erro.semConexao = true;
        throw erro;
    }

    if (resposta.status === 204) return null;

    const dados = await resposta.json().catch(() => null);

    if (!resposta.ok) {
        const mensagem = dados?.erro || `Erro ${resposta.status}`;
        // 401 geralmente é sessão expirada/token inválido — não é um
        // "erro do sistema" que o admin precisa ver no monitoramento,
        // então não reporta esse caso específico.
        if (resposta.status !== 401) {
            reportarFalha(caminho, mensagem, resposta.status);
        }
        const erro = new Error(mensagem);
        erro.status = resposta.status;
        throw erro;
    }

    return dados;
}

// Permite que as próprias telas registrem um evento de sucesso/erro
// que não vem naturalmente de uma chamada à API (ex: validação de
// formulário no cliente, ação que o usuário cancelou). Usado com
// moderação — a maior parte dos eventos já é coberta automaticamente
// pelo backend (ver controllers) e por reportarFalha() acima.
function registrarLog({ nivel, acao, mensagem, detalhes }) {
    const token = getToken();
    return fetch(`${BASE_URL}/api/logs`, {
        method: 'POST',
        headers: {
            'Content-Type': 'application/json',
            'X-Origem-Cliente': 'web',
            ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify({ nivel, origem: 'web', acao, mensagem, detalhes }),
    }).catch(() => {});
}

// Monta a URL completa de uma foto (Foto.url vem relativa à API —
// ver fotos.controller.js no backend).
function urlFoto(fotoUrl) {
    if (!fotoUrl) return null;
    return `${BASE_URL}${fotoUrl}`;
}

export const api = {
    urlFoto,

    // "identificador" pode ser o nome de usuário OU o email (ver
    // auth.controller.js) — a pessoa não precisa lembrar qual dos dois
    // cadastrou.
    login: (identificador, senha) =>
        requisitar('/auth/login', { method: 'POST', body: JSON.stringify({ identificador, senha }) }),

    // itens (reformulação 02/12/2026: sem código/etiqueta — ver
    // departamentoId/localizacaoFisica no lugar de setorAtualId)
    listarItens: (filtros = {}) => {
        const params = new URLSearchParams(filtros).toString();
        return requisitar(`/itens${params ? `?${params}` : ''}`);
    },
    buscarItem: (id) => requisitar(`/itens/${id}`),
    buscarHistoricoItem: (id) => requisitar(`/itens/${id}/eventos`),
    criarItem: (dados) => requisitar('/itens', { method: 'POST', body: JSON.stringify(dados) }),
    atualizarItem: (id, dados) =>
        requisitar(`/itens/${id}`, { method: 'PUT', body: JSON.stringify(dados) }),
    excluirItem: (id) => requisitar(`/itens/${id}`, { method: 'DELETE' }),
    // Exclui vários itens de uma vez (seleção múltipla na lista).
    excluirItensEmLote: (itemIds) =>
        requisitar('/itens/excluir-lote', { method: 'POST', body: JSON.stringify({ itemIds }) }),
    // Registra mudança de departamento e/ou situação e/ou localização
    // física do item, gerando um evento de movimentação no histórico.
    registrarMovimentacao: (id, dados) =>
        requisitar(`/itens/${id}/movimentar`, { method: 'POST', body: JSON.stringify(dados) }),

    // Exportação da lista de itens (relatório) em xlsx formatado,
    // respeitando os mesmos filtros usados na tela (busca,
    // departamento, situação — ver construirFiltro() no backend).
    //
    // sufixoArquivo (opcional) é só cosmético: a tela monta um texto
    // curto descrevendo o filtro ativo pra deixar isso visível no
    // nome do arquivo baixado, sem precisar abrir a planilha pra
    // saber o que foi exportado.
    baixarXlsxItens: async (filtros = {}, sufixoArquivo = '') => {
        const token = getToken();
        const params = new URLSearchParams(filtros).toString();
        const resposta = await fetch(`${BASE_URL}/api/itens/exportar/xlsx${params ? `?${params}` : ''}`, {
            headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!resposta.ok) throw new Error('Falha ao exportar a planilha de itens');

        const blob = await resposta.blob();
        const url = window.URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        const data = new Date().toISOString().slice(0, 10);
        link.download = `itens${sufixoArquivo ? `-${sufixoArquivo}` : ''}-${data}.xlsx`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.URL.revokeObjectURL(url);
    },

    // Exportação do relatório de uma campanha de inventário em xlsx
    // (ver campanhas.controller.js#exportarXlsx) — mesma mecânica de
    // baixarXlsxItens acima.
    baixarXlsxCampanha: async (campanhaId, sufixoArquivo = '') => {
        const token = getToken();
        const resposta = await fetch(`${BASE_URL}/api/campanhas/${campanhaId}/exportar/xlsx`, {
            headers: token ? { Authorization: `Bearer ${token}` } : {},
        });
        if (!resposta.ok) throw new Error('Falha ao exportar o relatório da campanha');

        const blob = await resposta.blob();
        const url = window.URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        const data = new Date().toISOString().slice(0, 10);
        link.download = `campanha${sufixoArquivo ? `-${sufixoArquivo}` : ''}-${data}.xlsx`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.URL.revokeObjectURL(url);
    },

    // fotos (cadastro/confirmação — ver fotos.controller.js)
    enviarFoto: (itemId, arquivo, tipo) => {
        const formData = new FormData();
        formData.append('foto', arquivo);
        formData.append('tipo', tipo);
        return requisitar(`/itens/${itemId}/fotos`, { method: 'POST', body: formData });
    },
    excluirFoto: (fotoId) => requisitar(`/fotos/${fotoId}`, { method: 'DELETE' }),

    // departamentos (substitui setores — ver escopoAcesso.js no
    // backend: cada papel só vê/opera os seus)
    listarDepartamentos: () => requisitar('/departamentos'),
    criarDepartamento: (dados) => requisitar('/departamentos', { method: 'POST', body: JSON.stringify(dados) }),
    atualizarDepartamento: (id, dados) =>
        requisitar(`/departamentos/${id}`, { method: 'PUT', body: JSON.stringify(dados) }),
    excluirDepartamento: (id) => requisitar(`/departamentos/${id}`, { method: 'DELETE' }),

    // usuarios (admin) — terminal obrigatório, departamentoIds (N-N)
    listarUsuarios: () => requisitar('/usuarios'),
    // Versão enxuta, aberta a admin/gerencia/supervisor (Fase 3 — ver
    // usuarios.controller.js#listarEquipe), usada pra montar a equipe
    // de uma campanha de inventário.
    listarEquipe: () => requisitar('/usuarios/equipe'),

    // Telemetria agregada do app mobile (Fase 3, doc §8) — admin only.
    listarTelemetria: () => requisitar('/telemetria'),
    criarUsuario: (dados) => requisitar('/usuarios', { method: 'POST', body: JSON.stringify(dados) }),
    atualizarUsuario: (id, dados) =>
        requisitar(`/usuarios/${id}`, { method: 'PUT', body: JSON.stringify(dados) }),
    // Mesma rota de atualizarUsuario (o backend já aceita "senha" no
    // corpo e faz o hash) — só um nome mais claro pro caso de uso.
    alterarSenhaUsuario: (id, senha) =>
        requisitar(`/usuarios/${id}`, { method: 'PUT', body: JSON.stringify({ senha }) }),

    // Monitoramento (admin) — ver web/src/app/logs/page.js
    listarLogs: (filtros = {}) => {
        const params = new URLSearchParams(filtros).toString();
        return requisitar(`/logs${params ? `?${params}` : ''}`);
    },
    resumoLogs: () => requisitar('/logs/resumo'),
    registrarLog,

    // Campanhas de inventário (Fase 3 — ver docs/construcao_app_mobile.md
    // §10/§11 e campanhas.controller.js no backend).
    listarCampanhas: () => requisitar('/campanhas'),
    buscarCampanha: (id) => requisitar(`/campanhas/${id}`),
    criarCampanha: (dados) => requisitar('/campanhas', { method: 'POST', body: JSON.stringify(dados) }),
    fecharCampanha: (id) => requisitar(`/campanhas/${id}/fechar`, { method: 'POST' }),
    reabrirItemCampanha: (campanhaId, itemId) =>
        requisitar(`/campanhas/${campanhaId}/itens/${itemId}/reabrir`, { method: 'POST' }),

    // Dispositivos (Fase 3, doc §8 — revogação).
    listarDispositivos: () => requisitar('/dispositivos'),
    revogarDispositivo: (id) => requisitar(`/dispositivos/${id}/revogar`, { method: 'POST' }),

    // Auditoria de operações mobile (Fase 3 — cobre o critério de
    // aceite "o web consegue consultar pendências, conflitos e
    // auditoria de cada operação", ver operacoesMobile.controller.js).
    listarOperacoesMobile: (filtros = {}) => {
        const params = new URLSearchParams(filtros).toString();
        return requisitar(`/mobile-operacoes${params ? `?${params}` : ''}`);
    },
};
