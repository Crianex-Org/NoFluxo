# Consolidação da branch Nofluxo dos Estudos — 18/10/2026

A branch canônica de desenvolvimento é `nofluxo-dos-estudos` no repositório privado
`Crianex/NoFluxo`. A consolidação usa a árvore de trabalho de design mais recente
como base e integra o trabalho exclusivo da árvore `feat/nofluxo-dos-estudos`.
As branches de origem e os snapshots anteriores permanecem como recuperação.

## Fontes congeladas

- Design: HEAD original `4813998fdc08bde86dd911825efdba45e97be0fe`, mais 103 caminhos
  modificados/novos não ignorados, capturados no snapshot
  `ec90c0a98baec0e221a2c36dda84508db50142cf` sem modificar arquivos, índice ou HEAD da origem.
- Estudos: snapshot completo `867d02d3554851fa24b385cc5c315fb292b800ef`, baseado no
  HEAD original `406df2d218a68f1a15ff99f4eefd4bd860d77769`.
- Snapshot de design anterior `5ac1177ca3115ab3e1f57e5f1b2abd56a884451a` é supersedido
  pelo snapshot atual e pela conciliação dos inventários; sua história é preservada.

## Resolução

- Preservada a apresentação atual: agrupamento Universidade/Concursos/Outros,
  recompensas, caminhos, estatísticas, simulado/resultado, leitor, links públicos,
  ícones e preparação das lojas. O guia ilustrado inteiro usa a edição atual de design.
- Integrados os contratos e ferramentas exclusivos de aceitação CGU, recuperação de
  recibos, provas de aprendizagem, revisão editorial, campanhas/índice, conteúdo e
  evidências históricas da outra branch.
- Integrada a revalidação de sessões em cache com isolamento por conta e fallback
  offline. Mantidos fechamento de modal, identidade de carregamento, acessibilidade,
  busca no catálogo, filtros/paginação de progresso e o componente de entrada direta
  no primeiro tópico sem trocar a composição atual da página inicial.
- O indexador reúne as campanhas com release fixo e verificação pré-dispatch da
  outra branch com `--output-dir`/`--legacy-output` explícitos do design. Importar
  o módulo não executa indexação; evidências existentes não podem ser sobrescritas.
- Dois guards de ferramentas locais agora recusam o próprio checkout mesmo quando
  ele fica em `/private/tmp`: saída privada de aceitação e workdir de bootstrap.
- Dossiers conservam as duas histórias datadas. Inventários são conciliados sem
  promover planos, capturas ou relatórios históricos a nova aceitação operacional.

## Verificação desta consolidação

- Backend TypeScript: `npm --prefix backend run type-check` passou.
- Backend Estudos: 416 testes passaram; 147 integrações opcionais foram puladas
  (`STUDY_INTEGRATION=0`), em 30 suítes aprovadas e 7 puladas.
- Frontend: 860 testes passaram, 22 pulados, com URL/chave sintéticas locais; nenhum
  segredo real foi copiado para o ambiente de teste.
- Python Estudos: 260 testes passaram em venv temporário com SymPy.
- Tokens: `npm run design:check` passou; a diferença gerada era só quebra de linha.
- Flutter: 218 testes passaram; `flutter analyze` sem issues.
- KB: inventários e 26 testes estruturais conferidos. Snapshot atualizado apenas
  para os caminhos reconciliados/revisados; drift anterior fora desse escopo é mantido.
- `frontend/check:boundaries` está ausente nas duas fontes Estudos; não é registrado
  como aprovado. A consolidação não introduz Functions/Realtime no cliente.

## Uso e limites

Selecione `nofluxo-dos-estudos` no clone `Documents/GitHub/NoFluxo` e instale as
dependências dos pacotes necessários. Configuração privada ignorada e estado do
banco não são transportados por Git. Configure os arquivos locais seguindo os
exemplos e o runbook antes de iniciar API/app. A suíte acima não iniciou os serviços
existentes nem aplicou migrations, importou conteúdo, chamou provedores pagos ou
publicou builds. Testes de integração com banco e jornadas nativas completas não
foram reexecutados nesta consolidação. A `main` e a automação de produção mantêm o
estado anterior ao trabalho; a branch consolidada ainda é desenvolvimento.


## Complemento da transferência — 19/10/2026

Por pedido do mantenedor, o trabalho posterior desta conversa passa a residir em
`/Users/otaviomaya/Documents/GitHub/NoFluxo`, branch `nofluxo-dos-estudos`.
A base privada era `5ab97eb353833fe5fd7bf602c0d36b2e60349248` e já reunia conteúdo,
agrupamento, design e aceitação CGU. Foram integrados os deltas locais dos commits
originais `4f4f486d1` e `7613a2b46`, além das revisões documentais posteriores:

- API produtiva separada, runtime de aluno, target de deploy, migrations 0024–0026
  e bundle guardado; configuração produtiva do app e teste da jornada Cálculo 1.
- Registro `CALCULO1-PRODUCAO.md` e recibos/capturas/revisões de publicação e
  aceitação. Esses resultados preservam a data original de 18/10; esta transferência
  não repete deploy, publicação, execução SQL, observação produtiva ou jornada nativa.
- Guia de fluxos edição 6: PDF de 44 páginas, fonte LaTeX e ZIP editável; contexto,
  expansão em salas/universidades, proposta de gratuidade e histórico acadêmico,
  separação estudante/administração e explicação dos guias de autoria por IA.
- DEC-STUDY-016–018, marca e notas dos sete dossiers, preservando as entradas e os
  aperfeiçoamentos já integrados na branch privada, inclusive acessibilidade iOS.

A origem permanece intacta como recuperação; nenhuma configuração privada ignorada
ou banco foi copiado. A dependência backend foi instalada pelo lockfile usando o
cache local. A verificação Flutter usou um `.env` sintético temporário, removido ao
terminar. O novo checkout ainda requer configuração privada própria para executar
serviços reais. As mudanças transferidas permanecem locais, sem push ou novo deploy.

Verificação local desta transferência:

- Flutter: 218 testes passaram; analyzer sem issues.
- Backend: TypeScript passou; 416 testes Estudos passaram e 147 integrações
  opcionais foram puladas em 7 suítes (30 suítes aprovadas).
- API: 7 checks de HTTP loopback com Auth/PostgreSQL simulados passaram.
- Deploy: 8 testes unitários do verificador de rollout passaram.
- SQL: `build_prod_apply.py --check` confirmou o bundle guardado, sem acesso a banco.
- KB: 26 testes passaram; inventário reconciliado e snapshot limitado aos caminhos
  transferidos/revistos. Drift anterior não é promovido a nova revisão.
- Transferência: 44 caminhos antes ausentes e todo o pacote Cálculo 1 conferidos
  byte a byte; agrupamento e guias de autoria já existentes conferem com a origem.
- PDF/LaTeX/README/metadados e ZIP conferidos contra a edição 6 da origem; os
  66 membros do ZIP têm CRC e conteúdo conferidos com os arquivos neste checkout.
  As páginas permanecem as mesmas renderizadas e revisadas na edição 6.

Não foram executados nesta transferência testes com banco real, novo ensaio de
migrations, integrações nativas ou observação do runtime de produção.
