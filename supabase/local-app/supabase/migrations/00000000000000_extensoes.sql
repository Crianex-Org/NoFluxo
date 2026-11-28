-- Extensões que o schema de produção usa, criadas antes do dump (00000000000001_schema_producao.sql).
-- Em produção, vector e pg_trgm estão no schema public (o export traz public.subvector, public.similarity...).
-- O dump com --schema public não emite CREATE EXTENSION, então elas vêm daqui, no mesmo schema.
CREATE EXTENSION IF NOT EXISTS vector WITH SCHEMA public;
CREATE EXTENSION IF NOT EXISTS pg_trgm WITH SCHEMA public;
