// Helpers de escopo de acesso por departamento — reformulação de
// 02/12/2026 (ver backend/prisma/schema.prisma pro contexto completo).
//
// Hierarquia de papéis (do mais amplo pro mais restrito):
//   admin       -> controla tudo, inclusive configurações de sistema;
//                  visão global do inventário, sem precisar de linha
//                  em usuarios_departamentos
//   gerencia    -> acesso privilegiado SÓ aos departamentos
//                  atribuídos (igual supervisor), sem acesso às
//                  telas/ações exclusivas de admin (TI). Até
//                  03/12/2026 tinha visão global — mudou a pedido:
//                  cada gerente só deve ver o que é do(s) seu(s)
//                  departamento(s).
//   supervisor  -> um ou mais departamentos (atribuídos via
//                  usuarios_departamentos)
//   encarregado -> um ou mais departamentos, um pouco mais limitado
//                  que supervisor (ver autorizar() nas rotas que
//                  diferenciam os dois)
//   operador    -> um ou mais departamentos, só acessos operacionais
//                  (registrar inventário/eventos)
//
// Só admin tem visão global por PAPEL, sem depender de linha em
// usuarios_departamentos. Todos os outros papéis (gerencia incluído)
// são restritos ao(s) departamento(s) atribuído(s) — um usuário
// desse tipo sem nenhum departamento atribuído não vê/opera item
// nenhum (filtroDepartamento() com lista vazia), de propósito.

const PAPEIS_VISAO_GLOBAL = ['admin'];

function temVisaoGlobal(usuario) {
    return PAPEIS_VISAO_GLOBAL.includes(usuario?.papel);
}

function eAdmin(usuario) {
    return usuario?.papel === 'admin';
}

// Ids (string, pra comparar sem se preocupar com BigInt vs Number)
// dos departamentos que esse usuário pode operar. Pra admin retorna
// null como sinal de "todos" — nunca uma lista vazia, que
// significaria "nenhum".
function departamentosDoUsuario(usuario) {
    if (temVisaoGlobal(usuario)) return null;
    return (usuario?.departamentoIds ?? []).map(String);
}

// Confere se o usuário pode operar o departamento informado
// (aceita o id em qualquer formato — bigint, number ou string).
function podeOperarDepartamento(usuario, departamentoId) {
    if (departamentoId === null || departamentoId === undefined) return false;
    if (temVisaoGlobal(usuario)) return true;
    const ids = departamentosDoUsuario(usuario);
    return ids.includes(String(departamentoId));
}

// Monta a cláusula "where" do Prisma pra filtrar por departamento
// conforme o escopo do usuário. Pra admin retorna {} (sem filtro =
// todos os departamentos); pros demais, restringe ao conjunto de
// ids do usuário. "campo" é o nome da coluna de FK pro departamento
// no model consultado (ex: "departamentoId").
function filtroDepartamento(usuario, campo = 'departamentoId') {
    if (temVisaoGlobal(usuario)) return {};
    const ids = departamentosDoUsuario(usuario);
    return { [campo]: { in: ids.map((id) => BigInt(id)) } };
}

// Achado do usuário 08/12/2026: além do departamento, operador(a) só
// deve conseguir cadastrar/conferir item do seu PRÓPRIO terminal
// atribuído (usuario.terminal — um valor só por usuário, ver
// schema.prisma). Os demais papéis (gerência/supervisor/encarregado/
// admin) seguem sem essa restrição extra: já fazem gestão
// cross-terminal dentro do(s) seu(s) departamento(s) normalmente.
const PAPEIS_RESTRITOS_POR_TERMINAL = ['operador'];

function restritoPorTerminal(usuario) {
    return PAPEIS_RESTRITOS_POR_TERMINAL.includes(usuario?.papel);
}

// Confere se o usuário pode operar o terminal informado. Quem não é
// restrito por terminal sempre pode (departamento já basta); quem é
// restrito só pode no seu próprio terminal — usuario.terminal vem
// revalidado do banco a cada request (ver middlewares/auth.js), não
// de uma claim antiga do token, pelo mesmo motivo já documentado lá
// pra papel/departamentoIds.
function podeOperarTerminal(usuario, terminal) {
    if (!restritoPorTerminal(usuario)) return true;
    return Boolean(terminal) && terminal === usuario?.terminal;
}

// Cláusula "where" do Prisma pra filtrar por terminal conforme o
// escopo do usuário — mesma ideia de filtroDepartamento() acima, só
// que pra terminal. Quem não é restrito por terminal recebe {} (sem
// filtro extra); operador recebe { terminal: <o seu> }, mesmo campo
// "terminal" que já existe em Item.
function filtroTerminal(usuario, campo = 'terminal') {
    if (!restritoPorTerminal(usuario)) return {};
    return { [campo]: usuario?.terminal };
}

module.exports = {
    temVisaoGlobal,
    eAdmin,
    departamentosDoUsuario,
    podeOperarDepartamento,
    filtroDepartamento,
    restritoPorTerminal,
    podeOperarTerminal,
    filtroTerminal,
};
