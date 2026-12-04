-- =========================================================
-- Migração manual 007 — base de dados pra Fase 1 da reformulação do
-- app mobile (ver docs/construcao_app_mobile.md).
--
-- Contexto:
--   - itens.versao: contador incrementado a cada alteração cadastral
--     ou de movimentação do item. É o "baseVersion" que uma operação
--     offline do app mobile envia — serve pra servidor detectar
--     conflito (alguém mudou o item enquanto o app estava offline)
--     em vez de aceitar sempre "o último pacote que chegou".
--   - itens_removidos: tombstone de item excluído. O pull incremental
--     (GET /api/v1/mobile/sync) precisa informar explicitamente que
--     um item sumiu do servidor — não dá pra inferir isso só de uma
--     lista que, de outra forma, só cresce.
--   - operacoes_mobile: garante idempotência de
--     POST /api/v1/mobile/operations — o app pode reenviar a mesma
--     operação (rede caiu antes de receber a resposta, por exemplo);
--     o operation_id como chave primária faz o servidor reconhecer o
--     reenvio e devolver o resultado já calculado ("already_applied")
--     em vez de aplicar de novo.
--
-- USO (banco já em produção, depois de aplicar o schema.sql original
-- uma vez):
--   cat backend/prisma/migrations-manuais/007_mobile_v1.sql | \
--     docker compose exec -T postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"
-- =========================================================

ALTER TABLE itens ADD COLUMN IF NOT EXISTS versao integer NOT NULL DEFAULT 1;

CREATE TABLE IF NOT EXISTS itens_removidos (
    id bigint PRIMARY KEY,
    departamento_id bigint NOT NULL,
    removido_em timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS itens_removidos_removido_em_idx ON itens_removidos (removido_em);

CREATE TABLE IF NOT EXISTS operacoes_mobile (
    operation_id character(36) PRIMARY KEY,
    dispositivo_id bigint NOT NULL,
    usuario_id bigint NOT NULL,
    tipo character varying(30) NOT NULL,
    item_id bigint,
    status character varying(20) NOT NULL,
    server_version integer,
    motivo character varying(255),
    criado_em timestamp(3) NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX IF NOT EXISTS operacoes_mobile_dispositivo_id_idx ON operacoes_mobile (dispositivo_id);
