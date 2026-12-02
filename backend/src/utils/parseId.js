// Valida e converte um ID vindo da URL/body (string) para BigInt.
//
// Antes disso, todo controller fazia `BigInt(req.params.id)` direto —
// um ID não numérico (link quebrado, digitação errada, etc.) lançava
// um SyntaxError cru que o errorHandler não sabia tratar como "entrada
// inválida" (virava 500 "Erro interno do servidor" em vez de um 400
// claro). `err.status` aqui é lido pelo errorHandler pra decidir a
// mensagem certa (ver middlewares/errorHandler.js).
function parseId(valor, nomeCampo = 'id') {
    const texto = String(valor ?? '').trim();

    if (!/^\d+$/.test(texto)) {
        const erro = new Error(`${nomeCampo} inválido`);
        erro.status = 400;
        throw erro;
    }

    return BigInt(texto);
}

module.exports = { parseId };
