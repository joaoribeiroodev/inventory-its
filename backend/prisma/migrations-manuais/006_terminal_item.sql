-- =========================================================
-- Migração manual 006 — adiciona "terminal" em itens.
--
-- Contexto: o cadastro de item ganhou um campo estruturado de
-- terminal (São Joaquim / Bom Despacho / Ferry Boat) — mesmo enum
-- "Terminal" já usado em usuarios.terminal — pré-preenchido com o
-- terminal do usuário logado, mas editável. É opcional e separado
-- de localizacao_fisica (que continua texto livre, pra detalhar o
-- local dentro do terminal), pra não quebrar itens já cadastrados
-- antes dessa adição.
--
-- USO (banco já em produção, depois de aplicar o schema.sql original
-- uma vez):
--   cat backend/prisma/migrations-manuais/006_terminal_item.sql | \
--     docker compose exec -T postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"
-- =========================================================

ALTER TABLE itens ADD COLUMN IF NOT EXISTS terminal "Terminal";
