// Helpers de escopo de acesso por departamento — reformulação de
// 02/12/2026 (ver backend/prisma/schema.prisma pro contexto completo).
//
// Hierarquia de papéis (do mais amplo pro mais restrito):
//   admin       -> controla tudo, inclusive configurações de sistema
//   gerencia    -> acesso privilegiado a todos os departamentos, sem
//                  acesso às telas/ações exclusivas de admin (TI)
//   supervisor  -> um ou mais departamentos (atribuídos via
//                  usuarios_departamentos)
//   encarregado -> um ou mais departamentos, um pouco mais limitado
//                  que supervisor (ver autorizar() nas rotas que
//                  diferenciam os dois)
//   operador    -> um ou mais departamentos, só acessos operacionais
//                  (registrar inventário/eventos)
//
// admin e gerencia têm visão global por PAPEL, não por linha em
// usuarios_departamentos — por isso não precisam (nem devem) ter
// linhas nessa tabela.

const PAPEIS_VISAO_GLOBAL = ['admin', 'gerencia'];

function temVisaoGlobal(usuario) {
    return PAPEIS_VISAO_GLOBAL.includes(usuario?.papel);
}

function eAdmin(usuario) {
    return usuario?.papel === 'admin';
}

// Ids (string, pra comparar sem se preocupar com BigInt vs Number)
// dos departamentos que esse usuário pode operar. Pra admin/gerencia
// retorna null como sinal de "todos" — nunca uma lista vazia, que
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
// conforme o escopo do usuário. Pra admin/gerencia retorna {} (sem
// filtro = todos os departamentos); pros demais, restringe ao
// conjunto de ids do usuário. "campo" é o nome da coluna de FK pro
// departamento no model consultado (ex: "departamentoId").
function filtroDepartamento(usuario, campo = 'departamentoId') {
    if (temVisaoGlobal(usuario)) return {};
    const ids = departamentosDoUsuario(usuario);
    return { [campo]: { in: ids.map((id) => BigInt(id)) } };
}

module.exports = {
    temVisaoGlobal,
    eAdmin,
    departamentosDoUsuario,
    podeOperarDepartamento,
    filtroDepartamento,
};
