// Rótulos legíveis do enum Terminal (ver schema.prisma) — agora um
// campo só do Usuario (onde a pessoa trabalha fisicamente),
// independente do Departamento (que é a unidade de controle de
// acesso/inventário desde a reformulação de 02/12/2026 — ver
// escopoAcesso.js). Usado em mensagens de log e na tela de usuários.
const ROTULOS_TERMINAL = {
    sao_joaquim: 'São Joaquim',
    bom_despacho: 'Bom Despacho',
    ferry_boat: 'Ferry Boat',
};

function rotuloTerminal(terminal) {
    return ROTULOS_TERMINAL[terminal] ?? terminal;
}

module.exports = { ROTULOS_TERMINAL, rotuloTerminal };
