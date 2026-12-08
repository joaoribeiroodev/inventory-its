// Banco local (SQLite) — cache offline-first.
//
// Fase 1 da reformulação do app mobile (ver
// docs/construcao_app_mobile.md, §5 e Ordem de implementação): schema
// reescrito do zero, alinhado com a reformulação do backend de
// 02/12/2026 (departamento no lugar de setor) e com o contrato novo
// de /api/v1/mobile (ver src/services/api.js e src/services/syncService.js).
// Bipagem de etiqueta/código de patrimônio/scanner saiu por completo
// — não existe mais nem no servidor, nem aqui.
//
// Tabelas:
//   config            chave/valor: endereço do servidor, dados do usuário logado, id do dispositivo
//                      (o TOKEN em si não fica aqui — ver AuthContext.js, vai pro expo-secure-store)
//   departamentos     cache simples (id + nome) — substitui "setores"
//   itens             cache ENXUTO dos itens, com "versao" (baseVersion — ver §5.2/§6.4)
//   operacoes         fila de operações offline aguardando sincronizar — substitui "eventos_pendentes";
//                      múltiplos tipos (não só movimentação) e estado explícito (ver §5.2)
//   fotos_pendentes   fotos capturadas offline aguardando upload, vinculadas a uma operação
//   sync_state        cursor do pull incremental (opaco, emitido pelo servidor — ver §6.2)
//
// Nada aqui guarda histórico de movimentação: quando o operador quer
// ver o histórico completo de um item, isso é buscado sob demanda na
// API (só funciona online) e não é persistido no dispositivo.
import * as SQLite from 'expo-sqlite';

let dbInstance = null;

export async function getDb() {
    if (dbInstance) return dbInstance;

    // Achado 07/12/2026: se a abertura/migração abaixo falhar na
    // primeira chamada, "dbInstance" não pode ficar setado com um
    // banco possivelmente a meio de migrar — senão toda chamada
    // seguinte devolveria esse mesmo banco quebrado sem nunca tentar
    // de novo (e sem reaplicar o CREATE TABLE/ALTER TABLE que faltou
    // rodar). Guardamos a instância só no final, depois de tudo dar
    // certo; em caso de erro, limpamos a variável de módulo pra uma
    // próxima chamada tentar do zero.
    let db;
    try {
        db = await abrirEMigrarBanco();
    } catch (err) {
        dbInstance = null;
        throw err;
    }
    dbInstance = db;
    return dbInstance;
}

async function abrirEMigrarBanco() {
    const dbInstance = await SQLite.openDatabaseAsync('inventory-its.db');

    // Schema anterior (pré-reformulação) girava em torno de
    // setor/etiqueta/código de patrimônio, removidos por completo do
    // servidor em 02/12/2026 — não existe dado de produção relevante
    // pra preservar daquele formato (mesma decisão já tomada no
    // schema do Postgres). Repovoar esse cache é automático na
    // próxima sincronização; a única coisa que não pode se perder é a
    // fila de operações offline ainda não sincronizadas — por isso
    // migramos ela à parte, abaixo, em vez de incluir num DROP cego.
    const tabelasAntigas = await dbInstance.getAllAsync(
        "SELECT name FROM sqlite_master WHERE type='table' AND name IN ('setores', 'eventos_pendentes')"
    );
    const existiaSchemaAntigo = tabelasAntigas.length > 0;

    await dbInstance.execAsync(`
        PRAGMA journal_mode = WAL;

        CREATE TABLE IF NOT EXISTS config (
            chave TEXT PRIMARY KEY NOT NULL,
            valor TEXT
        );

        CREATE TABLE IF NOT EXISTS departamentos (
            id TEXT PRIMARY KEY NOT NULL,
            nome TEXT NOT NULL
        );

        CREATE TABLE IF NOT EXISTS itens (
            id TEXT PRIMARY KEY NOT NULL,
            descricao TEXT NOT NULL,
            categoria TEXT,
            observacoes TEXT,
            departamento_id TEXT NOT NULL,
            departamento_nome TEXT,
            terminal TEXT,
            localizacao_fisica TEXT,
            situacao_atual TEXT NOT NULL,
            versao INTEGER NOT NULL DEFAULT 1,
            foto_cadastro_url TEXT,
            quantidade INTEGER NOT NULL DEFAULT 1,
            atualizado_em TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_itens_departamento_id ON itens (departamento_id);

        -- "estado" segue §5.2 do doc: PENDENTE | ENVIANDO | SINCRONIZADO |
        -- CONFLITO | REJEITADO. "payload" é o JSON cru que vai direto no
        -- corpo de POST /api/v1/mobile/operations (ver syncService.js) —
        -- evita ter que recompor o formato certo por tipo de operação na
        -- hora de reenviar.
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

        -- "status": PENDENTE (capturada, aguardando upload) | ENVIANDO |
        -- ENVIADO (já tem foto_servidor_id) | ERRO. Uma operação (ex:
        -- CONFERENCIA) só é enviada pro servidor depois que TODAS as suas
        -- fotos estiverem ENVIADO (ver syncService.js#enviarOperacoesPendentes)
        -- — a foto em si nunca viaja dentro do envelope da operação (ver
        -- docs/construcao_app_mobile.md §7), só a referência ao fotoId.
        CREATE TABLE IF NOT EXISTS fotos_pendentes (
            id TEXT PRIMARY KEY NOT NULL,
            operation_id TEXT NOT NULL,
            item_id TEXT NOT NULL,
            local_uri TEXT NOT NULL,
            hash TEXT,
            tamanho INTEGER,
            status TEXT NOT NULL DEFAULT 'PENDENTE',
            foto_servidor_id TEXT,
            ultimo_erro TEXT
        );

        CREATE INDEX IF NOT EXISTS idx_fotos_pendentes_operation_id ON fotos_pendentes (operation_id);

        -- Uma linha só (chave fixa "principal") guardando o cursor
        -- opaco do último pull incremental bem-sucedido — ver
        -- docs/construcao_app_mobile.md §6.2: o cursor é emitido pelo
        -- servidor, nunca calculado localmente.
        CREATE TABLE IF NOT EXISTS sync_state (
            chave TEXT PRIMARY KEY NOT NULL,
            cursor TEXT,
            ultima_sincronizacao_em TEXT
        );
    `);

    // Migração aditiva (04/12/2026 — achado do usuário: "itens sem
    // quantidade"; ver Item.quantidade no schema do backend).
    // CREATE TABLE IF NOT EXISTS acima não adiciona coluna numa
    // tabela "itens" que já existia de uma instalação anterior do
    // app — SQLite não tem "ADD COLUMN IF NOT EXISTS", então checamos
    // via PRAGMA table_info antes de tentar.
    const colunasItens = await dbInstance.getAllAsync('PRAGMA table_info(itens)');
    if (!colunasItens.some((c) => c.name === 'quantidade')) {
        await dbInstance.execAsync('ALTER TABLE itens ADD COLUMN quantidade INTEGER NOT NULL DEFAULT 1;');
    }

    if (existiaSchemaAntigo) {
        // Preserva a fila antiga de movimentação (se houver) convertendo
        // pro formato novo de "operacoes", em vez de simplesmente apagar
        // — é a única coisa nesse schema que não é só cache. Itens sem
        // "setor_novo_id"/"situacao_nova" (nenhuma mudança de verdade) são
        // descartados; o resto vira operação MOVIMENTACAO com
        // base_version 1 (não tínhamos controle de versão antes — na
        // pior das hipóteses um conflito real aparece como CONFLITO na
        // primeira sincronização, nunca como sobrescrita silenciosa).
        try {
            const eventosAntigos = await dbInstance.getAllAsync('SELECT * FROM eventos_pendentes');
            for (const evento of eventosAntigos) {
                if (!evento.item_id || (evento.setor_novo_id === null && !evento.situacao_nova)) continue;
                await dbInstance.runAsync(
                    `INSERT OR IGNORE INTO operacoes (operation_id, tipo, item_id, payload, base_version, estado, criado_em)
                     VALUES (?, 'MOVIMENTACAO', ?, ?, 1, 'PENDENTE', ?)`,
                    [
                        evento.uuid_evento,
                        evento.item_id,
                        JSON.stringify({ situacaoNova: evento.situacao_nova ?? null, observacao: evento.observacao ?? null }),
                        evento.criado_em,
                    ]
                );
            }
        } catch (err) {
            console.warn('[db] falha ao migrar fila antiga de eventos_pendentes — seguindo sem ela', err);
        }

        await dbInstance.execAsync('DROP TABLE IF EXISTS setores;');
        await dbInstance.execAsync('DROP TABLE IF EXISTS eventos_pendentes;');
    }

    return dbInstance;
}

