// Geração do código "padrão patrimônio" pra itens sem etiqueta física
// (ver itens.controller.js e lotes.controller.js). Centralizado aqui
// porque os dois controllers precisam gerar com a mesma regra, sempre
// dentro da mesma transação de quem chamou.

// Faixa reservada só pro sistema — nunca colide com um número de
// patrimônio real (os que a empresa já usa vão até ~10000, pelo
// levantamento de 2026).
const FAIXA_CODIGO_GERADO = 100000;

// Chave arbitrária fixa do lock consultivo abaixo — só precisa ser
// sempre a mesma, pra travar sempre o mesmo "recurso lógico".
const LOCK_GERAR_CODIGO = 746100100;

// Acha o menor número disponível nessa faixa, preenchendo os buracos
// deixados por exclusões. SEMPRE precisa ser chamada com "tx" sendo
// uma transação do Prisma (prisma.$transaction(async (tx) => ...)),
// nunca o client direto — ver pg_advisory_xact_lock abaixo, que só
// faz sentido (e só é liberado sozinho) dentro de uma transação.
//
// Lock consultivo: sem ele, duas chamadas concorrentes (dois admins
// gerando lote ao mesmo tempo, ou um duplo-clique) liam o mesmo
// conjunto de códigos já usados e calculavam o MESMO "próximo
// disponível" antes de qualquer uma das duas commitar — gerando dois
// itens DIFERENTES com o mesmo código, sem marcar patrimonioDuplicado
// (esse flag só existe no fluxo de cadastro manual — ver criar() em
// itens.controller.js). Com o lock, a segunda chamada espera a
// primeira transação terminar antes de ler os códigos usados, então
// sempre enxerga o código que acabou de ser reservado.
async function proximoNumeroDisponivel(tx) {
    await tx.$executeRawUnsafe(`SELECT pg_advisory_xact_lock(${LOCK_GERAR_CODIGO})`);

    // Busca todos os códigos (não dá pra filtrar numericamente no banco
    // com um WHERE direto, porque "codigo" é texto e a comparação
    // lexicográfica de string não bate com a numérica — ex.: "8644" >
    // "100000" como string, mas é menor como número). Com a escala do
    // inventário (algumas centenas/milhares de itens) isso é tranquilo.
    const itens = await tx.item.findMany({
        where: { codigo: { not: null } },
        select: { codigo: true },
    });

    const numerosUsados = new Set();
    for (const { codigo } of itens) {
        const numero = parseInt(codigo, 10);
        if (!Number.isNaN(numero) && numero >= FAIXA_CODIGO_GERADO) numerosUsados.add(numero);
    }

    let proximo = FAIXA_CODIGO_GERADO;
    while (numerosUsados.has(proximo)) proximo++;

    return String(proximo);
}

module.exports = { FAIXA_CODIGO_GERADO, proximoNumeroDisponivel };
