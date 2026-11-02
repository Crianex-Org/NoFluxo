# Primeiro acesso: concursos e faculdade

Implementação local em `codex/estudos-first-login`, iniciada em 01/11/2026 a partir
de `origin/main` (`c05b0ea20`). Diretório de trabalho isolado:
`/private/tmp/nofluxo-first-login-20261101`. Repositório ativo:
`Crianex-Org/NoFluxo`; o checkout compartilhado original não foi alterado.

## Comportamento

Depois de concluir a autenticação e a preparação do perfil, a conta sem
`user_metadata.study_setup_v1` entra em `/study-setup`:

1. **O que você quer estudar?** Concursos ou Faculdade, com escolha explícita.
2. Seleção múltipla dos concursos ou matérias que a API autenticada retorna em
   `GET /studies/subjects`, agrupados pelo `kind` publicado.

Os botões Continuar/Começar a estudar exigem seleção. Escolher depois conclui a
configuração com a área escolhida e nenhum percurso; na primeira etapa, salva
Todos. Voltar conserva o rascunho da mesma área; trocar de área limpa as seleções
incompatíveis. Conta → Meu caminho de estudo permite editar depois. Sair está
disponível na entrada, inclusive se a consulta ao catálogo falhar.

A confirmação é um `Supabase Auth updateUser` restrito à chave de metadados
`study_setup_v1`, com versão, grupo e IDs. Nome, consentimentos e demais metadados
são preservados. São preferências de personalização, nunca autorização de acesso,
proficiência ou matrícula. Nenhuma migration, Edge Function, Realtime ou nova
rota de backend é necessária. A exclusão da conta Auth já elimina seus metadados.

O primeiro acesso é oferecido uma vez por conta, inclusive às contas anteriores
que ainda não tenham a chave. A escolha acompanha a conta em outro aparelho;
o filtro temporário de navegação continua local. No estudo, percursos escolhidos
aparecem primeiro e o restante do catálogo continua explorável. Conteúdo removido
do catálogo não é recriado pelos IDs salvos.

O guard usa a disponibilidade de conta do `AuthGateway`, preservando as barreiras
de cadastro, perfil social e custódia Apple. Só mudanças de conta/conclusão de
onboarding atualizam o router; notificações de XP/sync não interferem no pop de
uma leitura. Finalizar substitui a entrada, sem Back para o login/onboarding.
Falha ao salvar mantém o rascunho e exige nova tentativa; callbacks de outra
época de conta não aplicam preferências à conta atual.

## Pesquisa e apresentação

Appllama MCP: oito créditos do saldo existente, sem compra. Pesquisa integral de
26 imagens e dois vídeos de onboarding: StudyFetch (`6663574866`, 17 entradas) e
Coursology (`6451455173`, 11 entradas). Referências principais:
`6663574866/onb_jobym` (papel/objetivo), `6663574866/onb_56qo5` (necessidade de
estudo), `6451455173/onb_5n391` (escolha inicial), `6451455173/onb_dnoro` e
`6451455173/onb_heg6v` (seleção/progresso). As mídias foram vistas, incluindo
sequências dos vídeos; URLs temporárias e pixels de terceiros não foram
versionados. Lista completa de IDs em `.deploy/evidence/first-login-20261101/`.

Adotados: uma pergunta por etapa, progresso discreto, escolhas grandes com
estado marcado e ação principal inferior. Tokens roxos e tipografia do NoFluxo
preservados. Em telas baixas, o rodapé passa para a área rolável para acomodar
200% de texto. A transição respeita a preferência de reduzir animações.

![Objetivo no iOS](evidence/first-login-20261101/ios-goal.png)

![Objetivo no Android](evidence/first-login-20261101/android-goal.png)

## Catálogo observado antes da publicação CGU

Consulta de produção em 02/11/2026 01:50 UTC (01/11 em Brasília), pela role
`study_learner`, dentro de `BEGIN READ ONLY`: o catálogo possui somente
**Cálculo 1**, ID `44815c19-4568-5fee-93fb-29c85b9129d7`, release
`1bcb8345-4c45-5b65-8845-67f2f37d3e87`, 1.054 adoções em `university_review`.
Não há sujeito CGU em produção nem filtro de elegibilidade por conta no endpoint.

O mantenedor confirmou a publicação do CGU local e dispensou a campanha de validação, solicitando publicação como está. A entrega passou a preparar uma prévia explícita, restrita ao snapshot congelado de 4.096 itens (3.900 questões e 196 teorias), com modo próprio `maintainer_preview` e validação pendente. Não houve chamada paga nem fabricação de revisão. O importador exige os hashes congelados e um selo igual ao do ensaio. A fonte e o fluxo operacional estão em [CGU-PREVIA-PRODUCAO.md](CGU-PREVIA-PRODUCAO.md). O estado de produção só será atualizado após o recibo de publicação e a verificação independente.

CGU e Álgebra usados na jornada sintética demonstram a interface futura; não
comprovam publicação. O teste também repete o fluxo com o catálogo observado em
produção, mostrando Cálculo 1 e o estado vazio verdadeiro para Concursos.

![Matérias observadas no catálogo](evidence/first-login-20261101/ios-faculdade-catalog.png)

## Recuperação da versão já distribuída

`main` ainda tinha o app 1.0.0 e não continha a fonte completa da versão 1.0.2
distribuída. O commit local `ca682a27a` recupera 53 arquivos modificados/novos
do snapshot isolado usado para construir 1.0.2+23, antes da mudança de onboarding.
Os 95 hashes do inventário ampliado conferiram, exceto o registrador Android
gerado, excluído da recuperação. Três arquivos posteriores de scripts/notas de
release foram recuperados separadamente, com hashes registrados. Não foram
copiados arquivos privados de ambiente, keystores, perfis ou artefatos de build.

Os guards operacionais posteriores de upload somente à biblioteca e de recusa a commit incerto também foram conciliados; 29 testes Python dos helpers passaram com rede simulada.

Essa recuperação preserva cadastro, Google/Apple, exclusão Apple e scripts locais
de build/upload. Não reconcilia automaticamente o backend social que já está em
produção com a `main` nem autoriza um deploy geral de todos os serviços.

## Verificação executada

- `flutter analyze`: sem problemas na conferência final registrada nos logs privados.
- `flutter test --reporter expanded`: 364 testes aprovados, quatro skips existentes.
- `test/study_setup_test.dart` e `test/auth_setup_test.dart`: modelo, fluxo,
  multisseleção, rascunho, erro/retry, sessão restaurada, troca de conta, edição,
  navegação sem retorno e 200% em paisagem; request/ack Supabase com HTTP simulado.
- `flutter drive` de `integration_test/study_setup_journey_test.dart`: aprovado em
  iOS 26.2 (simulador isolado) e Android (`emulator-5556`). Contas, catálogo e HTTP
  sintéticos; SQLite real em memória. As telas e gravações foram inspecionadas.
- Login real com provedor e gravação em uma conta produtiva não foram executados
  nesta tarefa. Os testes nativos não são recibos de publicação nem medidas de
  desempenho em aparelho físico.

Capturas próprias selecionadas estão acima. Logs, gravações e inventários ficam
em `.deploy/evidence/first-login-20261101/` e
`/private/tmp/nofluxo-first-login-native/`, fora do Git. O app novo ainda não foi
enviado às lojas. As versões 1.0.2 publicadas permanecem independentes deste código.

Comando reproduzível, usando um simulador de testes:

```sh
cd nofluxo_estudos
flutter test test/study_setup_test.dart test/auth_setup_test.dart
ONBOARDING_EVIDENCE_DIR=/private/tmp/nofluxo-setup-captures flutter drive --no-pub \
  -d <simulator-id> --driver=test_driver/study_setup.dart \
  --target=integration_test/study_setup_journey_test.dart
```

Verificação da KB: baseline de 605 erros legados, 601 após conciliar quatro entradas já inventariadas, nenhum erro novo. `kb:snapshot` foi tentado e recusado pelos links legados ausentes; o snapshot global foi preservado. A revisão desta entrega está registrada separadamente em `docs/kb/_provenance/FIRST_LOGIN_CGU_20261102.md`. `frontend check:boundaries` está ausente nesta main; o comando foi tentado e nenhuma superfície Svelte foi modificada. Black passou em 115 arquivos; Flake8 passou nos Python rastreados (os únicos avisos da busca ampla eram do helper iOS gerado/ignorado).

## Catálogo após a publicação CGU — 02/11/2026

A API produtiva agora retorna Cálculo 1 (`university`) e CGU · Infraestrutura de TI — Prévia (`concurso`) para a conta autenticada de verificação. A prévia mantém validação pendente e aviso na árvore; o catálogo é aberto a todas as contas autenticadas. Os estados vazios e Álgebra nas capturas anteriores continuam evidência local/sintética, não o catálogo atual. A nova UI de primeiro acesso continua aguardando um binário de loja. [Recibo de publicação](evidence/cgu-production-20261102.json).
