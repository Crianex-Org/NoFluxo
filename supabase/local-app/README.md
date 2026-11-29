# Supabase local do app

Ambiente de testes do app (frontend, backend e scripts do DBA) com o schema da produção e um catálogo
sintético. É isolado da pilha de estudos (`supabase/local-study`) e não usa `supabase/migrations/` direto:
aquela pasta não roda do zero pelo CLI (base sem timestamp, sufixos `b`, versão `20261116` repetida).

| O quê | Onde |
|---|---|
| Configuração (portas 5843x, Postgres 15 como a produção) | `supabase/config.toml` |
| Extensões que a produção tem em `public` (`vector`, `pg_trgm`) | `supabase/migrations/00000000000000_extensoes.sql` |
| Schema da produção (gerado por você, fora do Git) | `supabase/migrations/00000000000001_schema_producao.sql` |
| Seed básico: catálogo UnB sintético, turmas, calendário, usuário de teste | `supabase/seed.sql` |
| Linhas fictícias da UFRN, para depois da migration multi-tenant | `seed_ufrn_ficticio.sql` |
| Rodar SQL no banco local sem `psql` na máquina | `sql.sh` |

## Primeira vez

1. Instale um runtime de contêiner (Docker Desktop ou OrbStack) e o CLI:
   `brew install supabase/tap/supabase`.
2. Gere o schema da produção (só estrutura, sem dados). Com o CLI logado (`supabase login`), não precisa
   de senha nem de `supabase link`. Rode de uma pasta vazia fora do repo, para o CLI não ler outro
   `config.toml`:

   ```bash
   mkdir -p /tmp/nofluxo-dump/supabase && cd /tmp/nofluxo-dump
   supabase db dump --remote=lijmhbstgdinsukovyfl --schema public --workdir /tmp/nofluxo-dump \
     -f <repo>/supabase/local-app/supabase/migrations/00000000000001_schema_producao.sql
   ```

   O dump só lê a produção. Refaça quando a produção receber migration nova. Sem login, use
   `--db-url` com a connection string **Session pooler** do painel (botão *Connect*).
3. Suba: `supabase start --workdir supabase/local-app`. O CLI aplica as duas migrations acima e o seed.
   `supabase status --workdir supabase/local-app` mostra URL, chaves `anon`/`service_role` e o Studio
   (http://127.0.0.1:58433).

## Testar a migration da UFRN

```bash
./supabase/local-app/sql.sh supabase/migrations/20261125_universidade_multi_tenant.sql
./supabase/local-app/sql.sh supabase/migrations/20261125b_contas_sigaa.sql
./supabase/local-app/sql.sh supabase/local-app/seed_ufrn_ficticio.sql
./supabase/local-app/sql.sh -c "select universidade, count(*), min(id_curso) from cursos group by 1"
```

`supabase db reset --workdir supabase/local-app` volta ao estado da produção mais o seed, sem a migration da
UFRN. Para parar: `supabase stop --workdir supabase/local-app`.

## Apontar o app para o banco local

Use a URL `http://127.0.0.1:58431` e as chaves do `supabase status`. Login de teste:
`aluno@nofluxo.local` / `nofluxo-local` (e `aluno.ufrn@nofluxo.local` depois do seed da UFRN).

**Cuidado com a produção como padrão.** `DBA/database/config.py` usa a URL da produção quando
`SUPABASE_URL` não está definida, e lê o primeiro `.env` que encontrar (`backend/` antes da raiz). O dotenv
não sobrescreve variáveis já definidas, então exporte `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` do banco
local no shell **antes** de rodar backend ou scripts do DBA, e confira a URL impressa antes de qualquer escrita.

## Testar o "Conectar SIGAA"

Precisa das credenciais `UFRN_*` no `backend/.env` e de uma chave de cifra local, que não deve ser a da produção:
suba o backend com `SIGAA_TOKEN_KEYS="1:$(openssl rand -base64 32)"` e
`SIGAA_EMAILS_PERMITIDOS="aluno.ufrn@nofluxo.local"` (teste fechado: sem a lista, ninguém conecta), além das
variáveis do banco local. Entre
como `aluno.ufrn@nofluxo.local` e abra `/upload-historico`; o card "Conectar SIGAA" só aparece para conta da
UFRN. O login acontece na página da UFRN, que hoje devolve para `mobile.sti.ufrn.br`: copie o endereço dessa
página e cole no card. A chave gerada no shell some quando o backend para; com outra chave, o token gravado não
decifra mais, e basta conectar de novo.

## Limites

- O seed é sintético: códigos parecidos com os da UnB, nenhum dado copiado do banco. Não há
  `materias_vetorizadas` (a busca do Darcy precisa de embeddings reais).
- O seed usa as colunas que o código atual grava (`matrizes.status`, `calendario_academico.ano`...). Se o dump
  da produção divergir, o `supabase start` para no seed com o nome da coluna.
- Verificado em 28/11/2026 (CLI 3.4.0, Postgres 15.20, dump da produção do mesmo dia): `supabase start` aplica
  extensões, schema e seed sem erro; o `casar_disciplinas` da produção casa o histórico de teste com o catálogo
  do seed; as migrations de 25/11 entram sobre o schema real (inclusive reaplicadas), seguidas do seed da UFRN;
  os dois usuários fazem login e o RLS mostra a cada um só a própria linha de `users`.
- Até a F2 filtrar o catálogo por universidade, a chave `anon` lista cursos da UnB e da UFRN juntos.
