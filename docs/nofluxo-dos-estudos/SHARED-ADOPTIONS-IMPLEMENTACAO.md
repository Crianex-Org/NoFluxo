# Adoções compartilhadas entre releases — implementação local

Milestone1 autorizado em13/10/2026: reduzir amplificação de adoções/placements antes da fatia de aluno. Implementado na branch `feat/nofluxo-dos-estudos`, apenas no projeto PostgreSQL local `nofluxo-studies-local-20261012`, porta58422. Sem hosted, APIs de modelos, geração de embeddings, push/merge/deploy.

## Escolha e invariantes

Full snapshots copiam todos os memberships a cada release. Deltas ligados ao predecessor eliminam essa escrita mas a leitura precisa percorrer a cadeia e resolver a última alteração por item; checkpoints/rebase acrescentariam outro protocolo. Foi escolhida uma tabela de versões de adoção com payload de placements imutável e intervalos de número de release, particionados logicamente por época/subject. A consulta usa o número de release diretamente e não caminha pelos ancestrais. O contrato editorial já é linear: CAS do subject head e `UNIQUE(subject_id,revision_no)` impedem forks silenciosos. Ramos editoriais seriam um contrato novo, fora deste milestone.

`adoption_versions` mantém identidade, item/revisão, rationale e placements congelados. Os únicos updates internos são fechar o intervalo de release **ou** o intervalo de catálogo; o trigger rejeita alterações de payload, fechamento duplo, exclusão e reabertura. Releases sem mudança compartilham o mesmo ID de adoção. Uma mudança de placement cria somente uma versão; uma chamada idêntica retorna a adoção atual sem avançar o relógio. Uma atualização no mesmo release fecha o intervalo de catálogo e preserva as páginas antigas por `snapshot_seq`; quando a alteração acontece em um novo release, o fechamento é pelo número de release, mantendo o release anterior estável mesmo consultado no relógio atual.

`release_adoption_epochs` liga cada release ao mesmo domínio de versões. `initialize_adoption_release(new,expected)` exige mesmo subject, revision_no seguinte e head esperado, sob lock do relógio. `finalize_adoption_release` verifica todo o candidato efetivo: placements precisam existir no novo currículo e concordar com o tópico de avaliação/teoria; conteúdo herdado não pode sobreviver fora do currículo. A validação completa ocorre sem copiar seus memberships.

## Compatibilidade e segurança

A migration006 não reescreve/deleta registros nas tabelas legadas. Seeds uma época por head ativo, preservando IDs e intervalos de catálogo das adoções legadas. Releases históricos anteriores ao baseline usam as tabelas legadas; seus snapshots permanecem exatos. O bootstrap de um subject criado depois pode seedar sua época ao primeiro novo release. História legada ocupa espaço enquanto existir; não houve compactação retroativa nem purge.

API interna canônica:

```sql
study.resolve_adoptions(p_release_id uuid, p_seq bigint DEFAULT NULL)
-- TABLE(id,subject_id,curriculum_release_id,item_id,revision_id,rationale,
--       valid_from_seq,valid_to_seq,placements jsonb)
```

`placements` é um array de `{node_id,purpose}`. Para novos IDs não se deve fazer JOIN direto em `adoption_placements`: esse JOIN descreve apenas o armazenamento legado. `p_seq=NULL` usa committed_seq; sequências inválidas são rejeitadas. O chamador continua responsável por verificar autorização do subject/release. O resolver é privado ao backend; roles `anon` e `authenticated` não têm acesso à tabela/view/helpers. `service_role` recebe SELECT e EXECUTE dos helpers, sem autorização direta de INSERT/UPDATE/DELETE nas novas tabelas.

`adoption_references` é a união de referências históricas legadas e versões novas, para visibilidade editorial e controles de shared_write. Não é um inventário de adoções atuais nem delivery antispoiler ao aluno.

O serviço editorial substituiu todas as leituras runtime das tabelas físicas: inventory/cursors, inspeção de conteúdo, checkAuthority de shared ownership/adoption CAS/source visibility, candidato anterior, carried validation e coverage usam resolver ou references. `materialize` inicializa o novo release, grava apenas conteúdos/adoções explícitos e valida o candidato. O validation packet mantém seu contrato completo de adoptions; receipts/hash/publish/recover continuam com os mesmos campos.

## Evidência executada

- Migration006 aplicada no local; cópia do runtime corresponde à fonte. Uma correção durante a iteração preservou o ID legado ao seedar épocas. Somente IDs nas novas versões foram alinhados; legacy/content/head/releases ficaram intactos. Rehearsal do SQL001–006 em schema privado novo passou e foi integralmente rollbackado.
-49 testes editoriais existentes passaram;14 testes PG novos passaram: baseline/IDs, herança sem cópia, alteração pontual, snapshots temporais, idempotência, CAS, histórico imutável, predecessor stale, preview rollback, tópico incompatível, mutação de payload/routing, grants e snapshot inválido. O teste editorial existente de publicação concorrente continua verde. TypeScript passou.
- Banco original21 fixtures mantém fingerprint `e6f6e05ac75955e5147868bc75ad9dc14b73b9d8c2b221f246e026d6662084f6`; banco de desenvolvimento permanece1.960 questões/98 teorias.
- Benchmark real de helpers com1.000 subjects sintéticos,20 memberships cada e uma transição:20.000 itens históricos e20.000 atuais,21.000 versões compartilhadas,zero cópias legadas no novo release. Um subject teve12 releases/31 versões, profundidade256 e20 itens atuais. Todas as linhas sintéticas foram rollbackadas.
- Comparação física separada:1.000 subjects×20 questões×12 releases, uma mudança por release. Full snapshots:240.000 memberships,134.848.512 bytes; versões compartilhadas:31.000 versões mais routing/epochs,16.998.400 bytes. **7,93× menor** neste cenário. Count SQL warm local do subject refinado:mediana0,92ms/p95máximo1,82ms em15 amostras. Não são timings MCP/SLA.

Dados: [escala](SHARED-ADOPTIONS-SCALE.json) e [verificação/migration](SHARED-ADOPTIONS-VERIFICATION.json). Script: `scripts/studies/scale_shared_adoptions.cjs`; suite: `backend/tests-ts/studies-shared-adoptions.test.ts`; SQL: `supabase/migrations/202610120006_study_shared_adoptions.sql`.

## Limites e próximas camadas

A comparação física isola memberships: não inclui conteúdo, árvores, manifests/receipts, clock/audit, learner/analytics nem dados legados. Clones temporários mantêm colunas/checks/indexes, sem FK/triggers/RLS/ACL, páginas brutas antes de VACUUM; o resultado não estima fatura hosted. Parte da comparação é cenário construído, distinto das1.000 transições reais. Rollback remove as linhas, mas alocação/bloat temporários nas relações compartilhadas não são uma estimativa de storage atual de produção.

**Nodes/prerequisites ainda têm snapshots completos por release.** O maior problema de adoções/placements foi removido; não há prova de escala de todos os subsistemas. Banco editorial imutável e cadeia linear continuam pré-requisitos. Regras de tentativa, aprendizagem, correções/reset/offline e entrega sem gabarito pertencem ao milestone2. Flutter e telemetria pertencem ao milestone3/camada de runtime. Nada aqui aprova `local_review` como validação Claude/semântica de produção.

Reprodução autorizada local (não acessa modelos):

```sh
# bootstrap local deve confirmar a stack e aplicar apenas a cadeia study.
python3 scripts/studies/local_database.py
cd backend
STUDY_INTEGRATION=1 ./node_modules/.bin/jest tests-ts/studies-shared-adoptions.test.ts --runInBand
cd ..
node scripts/studies/scale_shared_adoptions.cjs
```

A execução exige `.env.local` privado existente e Node20. O benchmark declara rollback e não cria chave editorial/provider. Scripts físicos anteriores são evidência histórica e refletem as tabelas legadas; para novas medições de head deve-se usar `resolve_adoptions` e incluir epochs/versions.
