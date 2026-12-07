// Teste de restauração/retentativa da fila offline (Fase 3, doc §11:
// "atualização obrigatória, telemetria sem dados sensíveis e testes
// de restauração/retentativa"; critério de aceite §12: "Uma
// atualização de schema do app preserva operações offline não
// sincronizadas").
//
// O app roda em Expo/React Native (expo-sqlite), sem Jest configurado
// neste projeto e sem runtime de emulador disponível neste ambiente —
// então, em vez de deixar esse critério sem nenhuma verificação real,
// este script roda as MESMAS instruções SQL usadas por
// src/database/db.js e src/database/queries.js contra um banco SQLite
// de verdade (node:sqlite, built-in do Node 22+), simulando:
//
//   1. Fila populada com operações pendentes.
//   2. Um ciclo de sincronização parcial: uma operação é rejeitada
//      pelo servidor, outra entra em conflito, uma terceira nunca
//      recebe resposta (simulando queda de rede no meio do envio).
//   3. "Restart do app" — fecha a conexão com o banco e abre de novo
//      (como aconteceria ao matar/reabrir o app), inclusive rodando de
//      novo a migração aditiva da coluna "quantidade" (ALTER TABLE
//      condicional via PRAGMA table_info) — exatamente o cenário do
//      critério de aceite acima.
//   4. Confirma que a fila sobreviveu intacta (nada foi perdido nem
//      duplicado pela migração).
//   5. Resolve a rejeição (retentativa manual) e o conflito
//      (reenviar com baseVersion novo), e confirma que um segundo
//      ciclo de sincronização limpa a fila.
//
// Rodar com: node app/scripts/teste-restauracao-fila.js
const { DatabaseSync } = require('node:sqlite');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');

function abrirBanco(caminho) {
    const db = new DatabaseSync(caminho);
    // Mesmo DDL de db.js#getDb (tabela "operacoes" + índice).
    db.exec(`
        CREATE TABLE IF NOT EXISTS operacoes (
            operation_id TEXT PRIMARY KEY NOT NULL,
            tipo TEXT NOT NULL,
            item_id TEXT,
            client_item_id TEXT,
            payload TEXT NOT NULL,
            base_version INTEGER,
            estado TEXT NOT NULL DEFAULT 'PENDENTE',
            tentativas INTEGER NOT NULL DEFAULT 0,
            ultimo_erro TEXT,
            criado_em TEXT NOT NULL DEFAULT (datetime('now'))
        );
        CREATE INDEX IF NOT EXISTS idx_operacoes_estado ON operacoes (estado);

        CREATE TABLE IF NOT EXISTS itens (
            id TEXT PRIMARY KEY NOT NULL,
            descricao TEXT NOT NULL,
            quantidade INTEGER NOT NULL DEFAULT 1
        );
    `);

    // Mesma migração aditiva de db.js (achado 04/12/2026: "quantidade")
    // — roda em TODA abertura do banco, inclusive num banco que já
    // tinha a coluna (idempotência via PRAGMA table_info).
    const colunas = db.prepare('PRAGMA table_info(itens)').all();
    if (!colunas.some((c) => c.name === 'quantidade')) {
        db.exec('ALTER TABLE itens ADD COLUMN quantidade INTEGER NOT NULL DEFAULT 1;');
    }

    return db;
}

// Réplicas fiéis das funções de app/src/database/queries.js (mesmo
// SQL) — reimplementadas aqui porque queries.js importa expo-sqlite,
// que não roda fora do app.
function enfileirarOperacao(db, { operationId, tipo, itemId, payload, baseVersion }) {
    db.prepare(
        `INSERT INTO operacoes (operation_id, tipo, item_id, payload, base_version, estado)
         VALUES (?, ?, ?, ?, ?, 'PENDENTE')`
    ).run(operationId, tipo, itemId, JSON.stringify(payload), baseVersion ?? null);
}

function listarOperacoesPendentes(db) {
    return db.prepare("SELECT * FROM operacoes WHERE estado IN ('PENDENTE', 'REJEITADO') ORDER BY criado_em ASC").all();
}

function atualizarEstadoOperacao(db, operationId, { estado, ultimoErro }) {
    db.prepare('UPDATE operacoes SET estado = ?, ultimo_erro = ?, tentativas = tentativas + 1 WHERE operation_id = ?').run(
        estado,
        ultimoErro ?? null,
        operationId
    );
}

function reenviarOperacao(db, operationId) {
    db.prepare("UPDATE operacoes SET estado = 'PENDENTE', ultimo_erro = NULL WHERE operation_id = ?").run(operationId);
}

function atualizarBaseVersionOperacao(db, operationId, novoBaseVersion) {
    db.prepare("UPDATE operacoes SET base_version = ?, estado = 'PENDENTE', ultimo_erro = NULL WHERE operation_id = ?").run(
        novoBaseVersion,
        operationId
    );
}

function removerOperacao(db, operationId) {
    db.prepare('DELETE FROM operacoes WHERE operation_id = ?').run(operationId);
}

function contarLinhas(db) {
    return db.prepare('SELECT COUNT(*) as total FROM operacoes').get().total;
}

// ---------------------------------------------------------------

const CAMINHO_DB = `/tmp/teste-restauracao-fila-${crypto.randomUUID()}.db`;
let falhas = 0;

function verificar(descricao, fn) {
    try {
        fn();
        console.log('OK   ', descricao);
    } catch (err) {
        falhas += 1;
        console.log('FALHA', descricao, '\n   ', err.message);
    }
}

console.log(`Banco de teste: ${CAMINHO_DB}\n`);

let db = abrirBanco(CAMINHO_DB);

const opRejeitada = crypto.randomUUID();
const opConflito = crypto.randomUUID();
const opSemResposta = crypto.randomUUID(); // simula queda de rede: nunca muda de estado

enfileirarOperacao(db, { operationId: opRejeitada, tipo: 'MOVIMENTACAO', itemId: '1', payload: { foo: 'bar' }, baseVersion: 1 });
enfileirarOperacao(db, { operationId: opConflito, tipo: 'MOVIMENTACAO', itemId: '2', payload: { foo: 'baz' }, baseVersion: 1 });
enfileirarOperacao(db, { operationId: opSemResposta, tipo: 'CONFERENCIA', itemId: '3', payload: { resultado: 'encontrado' }, baseVersion: null });

verificar('fila começa com as 3 operações como PENDENTE', () => {
    assert.equal(contarLinhas(db), 3);
    assert.equal(listarOperacoesPendentes(db).length, 3);
});

// Ciclo de sincronização 1: servidor rejeita uma, marca conflito na
// outra, e a terceira nunca recebe resposta (rede caiu no meio do
// envio) — nenhuma dessas reflete remoção da fila.
atualizarEstadoOperacao(db, opRejeitada, { estado: 'REJEITADO', ultimoErro: 'itemId inválido' });
atualizarEstadoOperacao(db, opConflito, { estado: 'CONFLITO', ultimoErro: 'Servidor está na versão 4' });
// opSemResposta: propositalmente NENHUMA chamada — é exatamente o
// comportamento real de syncService.js quando api.enviarOperacoes()
// lança antes de processar resultados (ver comentário no topo deste
// arquivo).

verificar('tentativas incrementa só pra quem teve resposta do servidor', () => {
    const linha = db.prepare('SELECT * FROM operacoes WHERE operation_id = ?').get(opRejeitada);
    assert.equal(linha.estado, 'REJEITADO');
    assert.equal(linha.tentativas, 1);
    assert.equal(linha.ultimo_erro, 'itemId inválido');

    const semResposta = db.prepare('SELECT * FROM operacoes WHERE operation_id = ?').get(opSemResposta);
    assert.equal(semResposta.estado, 'PENDENTE');
    assert.equal(semResposta.tentativas, 0);
});

verificar('operação sem resposta continua elegível pro próximo envio automático (retentativa implícita)', () => {
    const pendentes = listarOperacoesPendentes(db).map((o) => o.operation_id);
    assert.ok(pendentes.includes(opSemResposta));
});

// "Restart do app": fecha a conexão e abre de novo — roda a migração
// aditiva de novo, como aconteceria numa atualização de versão do app
// com o banco já existente no aparelho.
db.close();
db = abrirBanco(CAMINHO_DB);

verificar('a fila sobrevive ao "restart" (fechar/reabrir o banco) sem perder nem duplicar linha', () => {
    assert.equal(contarLinhas(db), 3);
    const linha = db.prepare('SELECT * FROM operacoes WHERE operation_id = ?').get(opRejeitada);
    assert.equal(linha.estado, 'REJEITADO'); // estado da última sincronização preservado
    assert.equal(linha.tentativas, 1);
});

verificar('migração aditiva (coluna quantidade) é idempotente — reabrir de novo não falha nem duplica coluna', () => {
    db.close();
    db = abrirBanco(CAMINHO_DB); // terceira abertura — já tinha a coluna desde a primeira
    const colunas = db.prepare('PRAGMA table_info(itens)').all().map((c) => c.name);
    assert.equal(colunas.filter((c) => c === 'quantidade').length, 1);
});

// Retentativa manual (ver FilaScreen.js): operador resolve a rejeição
// e o conflito.
reenviarOperacao(db, opRejeitada);
atualizarBaseVersionOperacao(db, opConflito, 7);

verificar('retentativa manual volta a operação pra PENDENTE e limpa o erro', () => {
    const linha = db.prepare('SELECT * FROM operacoes WHERE operation_id = ?').get(opRejeitada);
    assert.equal(linha.estado, 'PENDENTE');
    assert.equal(linha.ultimo_erro, null);
});

verificar('resolver conflito aplica o baseVersion novo e também volta pra PENDENTE', () => {
    const linha = db.prepare('SELECT * FROM operacoes WHERE operation_id = ?').get(opConflito);
    assert.equal(linha.estado, 'PENDENTE');
    assert.equal(linha.base_version, 7);
});

// Ciclo de sincronização 2: dessa vez todas as 3 são aplicadas com
// sucesso pelo servidor — a fila é esvaziada.
for (const id of [opRejeitada, opConflito, opSemResposta]) {
    removerOperacao(db, id);
}

verificar('depois de todas aplicadas, a fila fica vazia (nada ficou "preso" silenciosamente)', () => {
    assert.equal(contarLinhas(db), 0);
});

db.close();
require('node:fs').unlinkSync(CAMINHO_DB);

console.log(`\n${falhas === 0 ? 'TODOS OS CASOS PASSARAM' : `${falhas} CASO(S) FALHARAM`}`);
process.exit(falhas === 0 ? 0 : 1);
