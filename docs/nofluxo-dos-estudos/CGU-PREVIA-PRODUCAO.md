# CGU: publicação como prévia do mantenedor

DEC-STUDY-026 registra a instrução explícita de publicar o conteúdo local como
está, sem executar a campanha de validação. A condição pública é **Prévia** e o
estado continua **validação pendente**. Os ensaios abaixo verificam integridade e
funcionamento técnico; não constituem revisão dos enunciados ou gabaritos.

## Fonte congelada e autorização

| Campo | Valor |
| --- | --- |
| Sujeito | `0794dbc3-08d1-54f7-9c0c-3bd18a56a519` |
| Release | `98c43134-66fc-5b0c-bcaf-d913dfea0201` |
| Snapshot SHA-256 | `55355b05600835b0615d78b04788802780611325899fe30f5362adf92aa5ea86` |
| Conteúdo | 3.900 questões e 196 teorias, 4.096 adoções |
| Selo dos ensaios | `2c0e04ee4a9457aa1a563be3897ed44d6edbb0376936f6e1ace3ac856d8bea33` |
| Título publicado | CGU · Infraestrutura de TI — Prévia |
| Validação | `pending`; recibos `semantic_status=not_run` |

O arquivo fonte privado está em `.deploy/cgu-preview-20261101/source.json`;
não deve ir para o Git. `export_cgu_preview.ts` lê exclusivamente o banco local
em transação READ ONLY. O snapshot preserva textos, opções, respostas, autoria e
dependências, excluindo usuários e vetores. A publicação limpa apenas referências
de autoria a contas locais, mantém os rótulos de origem e acrescenta a declaração
de prévia ao contexto/título do curso.

A migration `202610120032` aceita exclusivamente esses IDs/hash e o texto de
autorização do mantenedor. Não altera o caminho `agent_semantic` nem habilita
`local_review` em produção. `maintainer_previews` fica protegido por RLS e sem
acesso dos clientes; só o dono PostgreSQL pode registrar a dispensa, emitir recibo
estrutural, selar ou desabilitar. A projeção `maintainer_preview_access` entrega
apenas release/sujeito/aviso/status ao backend learner. Nenhum EXECUTE adicional
é concedido à role, mantendo compatibilidade com a imagem produtiva anterior.

Revisões, contratos e fontes publicados já são imutáveis. A migration também
congela o sujeito e impede mudanças na associação de itens à release selada.
Avanços de história que conservem a release antiga continuam possíveis. O selo
é calculado uma vez; a leitura não precisa recalcular os 4.096 hashes por request.

## Ensaios e preservação

O importador `import_cgu_preview.ts` só aceita o snapshot com o hash fixo. Fora de
scratch loopback, exige confirmação de produção, o projeto
`lijmhbstgdinsukovyfl`, role `postgres` e o selo esperado do ensaio. Dependências
existentes precisam coincidir em todos os campos importados. Não existe UPDATE
de payload ou sobrescrita de conflito.

As taxonomias do snapshot recebem IDs UUID v5 e números de revisão estáveis
no namespace desta prévia. Isso separa a taxonomia local expandida da
“Universidade — Matemática” já publicada em Cálculo, que reutilizava um ID
local com metadados distintos. Títulos, hierarquia e classificações são
preservados; enunciados, gabaritos, revisões de tópico, contratos e o selo
de conteúdo continuam iguais. Colisões restantes são recusadas, sem UPDATE
de dependências existentes.

O staging de rascunhos e as publicações/adoções são feitos em lotes de 32. O curso
permanece oculto até a transação final de modos e selo. Falha intermediária pode
ser retomada sem duplicar itens ou alterar um curso existente; replay após selo
confere a identidade e nunca reabilita uma prévia desativada. Gabaritos originais
são preservados por igualdade de `payload_hash`; contratos também são conferidos.

Executado localmente:

- Dois ensaios integrais em PostgreSQL 17 e um em PostgreSQL 15.8: mesmo selo.
- Maior transação no ensaio PG15: 3.143 ms. Esse tempo local não garante duração
  idêntica no servidor; o lote limita a janela de bloqueio do catálogo.
- Suíte PG15.8 de migrations, reexecução, recusas, adoção de prefixos e timeout de
  locks: aprovada; 49 testes Python do gerador aprovados.
- Backend: 1.798 testes aprovados, 193 skips existentes.
- `check_cgu_preview.cjs`: 19 checks reais de HTTP/RLS em scratch, incluindo
  listagem, aviso de prévia, prática, resposta, projeção de progresso, isolamento,
  recusa anônima, imutabilidade, privilégios e rollback de desabilitação. Somente
  usuários descartáveis locais; nenhuma resposta produtiva foi enviada.

Preflight produtivo somente leitura: PostgreSQL 15.8, 29 migrations com SHA igual
à fonte; apenas Cálculo 1 no catálogo. Head Cálculo
`1bcb8345-4c45-5b65-8845-67f2f37d3e87`, hash
`0503ea84752f9defa4cb80553d62b9610de8883b3d0279b8f36fbf705dacb7b1`.
O pós-voo precisa preservar esses dois valores. Snapshot de contagens anterior:
17 sessões, 17 tentativas e sete leituras; atividade legítima de usuários pode
aumentá-las. Nenhuma etapa do importador modifica tabelas de progresso/Auth.

## Operação

Credenciais ficam em arquivo privado fora do Git. O aplicador passa a senha por
ambiente de processo, não por argumento. Não executar os comandos de produção
por ler este documento: a autorização aplicável é o pedido do mantenedor.

```sh
# Conferir a fonte gerada e compilar o candidato da PR.
python3 scripts/studies/build_prod_apply.py --check
npm --prefix backend run build

# Somente após os checks da PR e o preflight do projeto/ledger.
node scripts/studies/apply_cgu_preview_schema.cjs --production \
  --confirm-cgu-preview --env-file <arquivo-privado> \
  --log .deploy/cgu-preview-20261101/schema-apply.log

backend/node_modules/.bin/tsx scripts/studies/import_cgu_preview.ts \
  --production --confirm-cgu-preview --env-file <arquivo-privado> \
  --source .deploy/cgu-preview-20261101/source.json \
  --expected-seal 2c0e04ee4a9457aa1a563be3897ed44d6edbb0376936f6e1ace3ac856d8bea33 \
  --receipt .deploy/cgu-preview-20261101/production-import.json
```

O rollout deve atualizar somente `nofluxo-studies-api`, preservando a imagem base
e alterando os quatro módulos compilados da entrega, além dos dois pacotes
transitivos corrigidos no lockfile (`@hono/node-server` e `follow-redirects`). O baseline desses módulos
conferiu byte a byte com o runtime antes do overlay. A detecção da projeção ocorre
no boot; as instâncias anteriores continuam servindo Cálculo 1 durante o import.
Confirmar rollout, health do commit, catálogo autenticado, árvore/aviso CGU e hash
inalterado de Cálculo 1. O frontend e o backend geral permanecem fora do rollout.

Rollback de conteúdo: `study.disable_maintainer_preview(release_id, motivo)` pelo
dono PostgreSQL. Oculta a prévia e mantém conteúdo, sessões e progresso. Não usar
DROP de schema nem apagar usuários. A imagem anterior permanece compatível com
o schema porque a allowlist de EXECUTE do learner não mudou.

## Estado da execução

Publicação produtiva confirmada em 2026-11-02T04:17:47.216Z, fonte `8a239f76917946b7132971e4c2e7d4051047adc7`, após os checks do PR #383
passarem. Migration 0032 e os 4.096 itens foram importados com o mesmo selo dos
ensaios. O catálogo autenticado retorna Cálculo 1 e **CGU · Infraestrutura de TI —
Prévia**; a árvore CGU retorna o aviso e `validation_status=pending`.

O rollout alterou somente a imagem do Studies API, com guard de resourceVersion,
dry-run de servidor e conferência dos arquivos do runtime. Head/hash de Cálculo
1 e metadados/nós da taxonomia anterior foram preservados. As contagens passaram
de 17 sessões/17 tentativas/7 leituras para 18/18/7: outra conta produtiva criou
uma prática de Cálculo 1 e uma tentativa durante a janela; o importador não
escreve em dados de aprendizado. O primeiro import havia recusado a colisão da taxonomia e
revertido sua transação; o namespace separado passou pelo novo ensaio e CI antes
da retomada. Nenhuma revisão semântica foi executada.

[Recibo sanitizado de produção](evidence/cgu-production-20261102.json).
Recibos privados e snapshot permanecem na pasta ignorada `.deploy/cgu-preview-20261101`.
A nova jornada de primeiro acesso ainda precisa de um novo binário nas lojas.
Nenhum binário foi submetido nesta entrega; o PR permanece aberto e sem merge.

CI: Unicode fixado em Python 3.12; ausência de container confirmada por inventário
Docker exato; duas dependências transitivas corrigidas. O backend teve 1.798 testes
aprovados/193 skips existentes e audit de produção sem vulnerabilidades. Os erros
legados da KB continuam explícitos e o snapshot global não foi regravado.

Pós-revisão do CI: a main introduziu `testes-acompanham-codigo` durante a entrega. Dois testes Jest foram ampliados com nove regressões novas, executando o SQL real de catálogo/roster/comunidade em PostgreSQL WASM para prévias habilitadas, desabilitadas, não seladas, fora de release e fallback sem a projeção; também cobrem a detecção estrita do capability e o health. As duas suítes passaram 48 testes e o novo guard passou. Somente testes/documentação mudaram depois do deploy.

A sincronização dos cinco arquivos de política/metadados da main revelou uma lista de gatilhos Dependabot desatualizada. A lista agora inclui o novo workflow de testes e preserva os controles existentes de autor/commit/checks. O teste de workflows e as duas suítes de prévia passaram: 64 testes em três suítes. Nenhum módulo de produção foi alterado após o commit implantado.
