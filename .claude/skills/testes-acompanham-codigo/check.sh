#!/usr/bin/env bash
# Verifica se, para cada arquivo de código alterado, algum teste que o importa também foi alterado.
#
# Uso:
#   bash .claude/skills/testes-acompanham-codigo/check.sh                 # working tree + branch vs origin/main
#   bash .claude/skills/testes-acompanham-codigo/check.sh <base> <head>   # ex.: origin/main minha-branch
#
# Saída: uma linha por arquivo de código alterado (OK / SEM-TESTE-ALTERADO / SEM-TESTE-EXISTENTE).
# Exit code 1 se houver ao menos um SEM-TESTE-ALTERADO ou SEM-TESTE-EXISTENTE.
set -u
cd "$(git rev-parse --show-toplevel)"

BASE="${1:-}"
REF="${2:-}"   # vazio = working tree
if [ -z "$BASE" ]; then
  if git rev-parse --verify -q origin/main >/dev/null; then
    BASE="$(git merge-base HEAD origin/main)"
  else
    BASE="$(git merge-base HEAD main)"
  fi
fi

if [ -n "$REF" ]; then
  CHANGED="$(git diff --name-only --diff-filter=AMR "$BASE...$REF")"
else
  CHANGED="$( { git diff --name-only --diff-filter=AMR "$BASE"; git ls-files --others --exclude-standard; } | sort -u )"
fi

is_test() {
  case "$1" in
    */tests-ts/*|*/tests-e2e/*|*/tests/*|*.test.ts|*.spec.ts|*.test.js|*/test_*.py|test_*.py|*_test.py) return 0 ;;
  esac
  return 1
}

# Código de produção que exige teste (ignora docs, config, tipos, estilos, migrations e dados).
is_code() {
  case "$1" in
    backend/src/*.ts|frontend/src/*.ts|frontend/src/*.svelte|DBA/*.py|mcp_agent/*.py) ;;
    *) return 1 ;;
  esac
  case "$1" in
    *.d.ts|*/types/*|*/interfaces.ts|*/config/*|*/migrations/*|*/node_modules/*) return 1 ;;
  esac
  return 0
}

read_file() {
  if [ -n "$REF" ]; then git show "$REF:$1" 2>/dev/null; else cat "$1" 2>/dev/null; fi
}

TESTS_CHANGED=""
while read -r f; do
  [ -n "$f" ] && is_test "$f" && TESTS_CHANGED="$TESTS_CHANGED $f"
done <<< "$CHANGED"

FAIL=0
echo "Base: $BASE${REF:+ ... $REF}"
echo

while read -r f; do
  [ -z "$f" ] && continue
  is_test "$f" && continue
  is_code "$f" || continue

  stem="$(basename "$f")"; stem="${stem%.*}"
  # Escapa metacaracteres de regex: rotas SvelteKit (+page, +layout) têm "+" no nome.
  stem="$(printf '%s' "$stem" | sed 's/[][\.*^$+?(){}|]/\\&/g')"
  # index.ts também é importado pela pasta ("../agente/tools"), sem o nome do arquivo.
  if [ "$stem" = "index" ]; then
    pasta="$(basename "$(dirname "$f")" | sed 's/[][\.*^$+?(){}|]/\\&/g')"
    stem="(index|${pasta})"
  fi
  # Testes que IMPORTAM o módulo: último segmento do caminho == nome do arquivo (TS) ou import/from (Python).
  # Python: "from mod import", "import mod", "from pkg.mod import", "import a, mod".
  PAT="/${stem}(\.(js|ts|svelte))?['\"]|^[[:space:]]*(import|from)[[:space:]]+([^#]*[[:space:].,])?${stem}([[:space:],]|$)"
  if [ -n "$REF" ]; then
    RAW="$(git grep -l -E "$PAT" "$REF" -- backend/tests-ts frontend/src frontend/tests-e2e DBA/tests mcp_agent 2>/dev/null | sed "s|^$REF:||")"
  else
    RAW="$(git grep -l -E "$PAT" -- backend/tests-ts frontend/src frontend/tests-e2e DBA/tests mcp_agent 2>/dev/null)"
  fi
  REFS=()
  while read -r t; do
    [ -n "$t" ] && is_test "$t" && REFS+=("$t")
  done <<< "$RAW"

  # Testes alterados nesta mudança que importam o módulo (inclui testes novos).
  touched=""
  for t in $TESTS_CHANGED; do
    if read_file "$t" | grep -qE "$PAT"; then touched="$touched $t"; fi
  done

  if [ -n "$touched" ]; then
    echo "OK                   $f  <-$touched"
  elif [ "${#REFS[@]}" -eq 0 ]; then
    echo "SEM-TESTE-EXISTENTE  $f  (nenhum teste importa este módulo: crie um)"
    FAIL=1
  else
    extra=""
    [ "${#REFS[@]}" -gt 2 ] && extra=" +$(( ${#REFS[@]} - 2 ))"
    echo "SEM-TESTE-ALTERADO   $f  (testes existentes não tocados: ${REFS[0]} ${REFS[1]:-}$extra)"
    FAIL=1
  fi
done <<< "$CHANGED"

echo
if [ "$FAIL" -eq 0 ]; then
  echo "Resultado: tudo certo (ou nenhum código de produção alterado)."
else
  echo "Resultado: há código alterado sem teste correspondente alterado."
fi
exit "$FAIL"
