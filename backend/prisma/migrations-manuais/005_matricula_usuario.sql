-- =========================================================
-- Migração manual 005 — adiciona "matrícula" em usuários.
--
-- Contexto: o painel passou a ter um campo de matrícula (número de
-- identificação interna do funcionário) no cadastro/edição de
-- usuário. É opcional (contas já existentes não têm matrícula
-- preenchida) e único quando preenchido — no Postgres, uma coluna
-- UNIQUE nullable permite qualquer quantidade de NULLs, então várias
-- contas sem matrícula convivem normalmente, só não pode repetir uma
-- matrícula já usada por outra conta.
--
-- USO (banco já em produção, depois de aplicar o schema.sql original
-- uma vez):
--   cat backend/prisma/migrations-manuais/005_matricula_usuario.sql | \
--     docker compose exec -T postgres psql -U "$POSTGRES_USER" -d "$POSTGRES_DB"
-- =========================================================

ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS matricula character varying(40);

DO $$ BEGIN
    ALTER TABLE usuarios ADD CONSTRAINT usuarios_matricula_key UNIQUE (matricula);
EXCEPTION WHEN duplicate_object THEN NULL; END $$;
