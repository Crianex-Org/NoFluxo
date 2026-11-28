#!/usr/bin/env bash
# Roda SQL no Postgres do Supabase local do app (contêiner supabase_db_nofluxo-app-local), com ON_ERROR_STOP.
# Não precisa de psql na máquina: usa o psql de dentro do contêiner. Recusa qualquer alvo que não seja o local.
#
#   ./supabase/local-app/sql.sh supabase/migrations/20261125_universidade_multi_tenant.sql
#   ./supabase/local-app/sql.sh -c "select universidade, count(*) from cursos group by 1"
set -euo pipefail

CONTAINER="supabase_db_nofluxo-app-local"

if ! docker ps --format '{{.Names}}' | grep -qx "$CONTAINER"; then
  echo "O contêiner $CONTAINER não está rodando. Suba antes: supabase start --workdir supabase/local-app" >&2
  exit 1
fi

# Senha padrão do Supabase local (não é segredo); conexão TCP dentro do próprio contêiner.
psql_local=(docker exec -i -e PGPASSWORD=postgres "$CONTAINER"
  psql -h 127.0.0.1 -U postgres -d postgres -v ON_ERROR_STOP=1)

if [ "${1:-}" = "-c" ]; then
  : "${2:?informe o SQL depois de -c}"
  "${psql_local[@]}" "$@"   # aceita vários -c "SQL" em sequência
else
  arquivo="${1:?informe o arquivo .sql ou -c \"SQL\"}"
  "${psql_local[@]}" < "$arquivo"
fi
