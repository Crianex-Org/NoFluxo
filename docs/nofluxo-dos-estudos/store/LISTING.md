# NoFluxo dos Estudos — textos das lojas (pt-BR)

Rascunho para revisão do mantenedor antes de entrar nos consoles. Limites de caracteres conferidos
(contagem entre parênteses). Fonte das afirmações: o app atual (`nofluxo_estudos/`) e a política em
`/estudos/privacidade`.

## Identidade

| Campo | Valor |
|---|---|
| Nome (ambas) | NoFluxo dos Estudos (19/30) |
| iOS bundle / Play package | `com.crianex.nofluxoEstudos` / `com.crianex.nofluxoestudos` |
| Categoria | Educação |
| Preço | Grátis, sem compras no app, sem anúncios |
| Política de privacidade | https://no-fluxo.crianex.com/estudos/privacidade |
| Suporte | https://no-fluxo.crianex.com/estudos/suporte |
| Exclusão de conta (Play) | https://no-fluxo.crianex.com/excluir-conta |
| Regras da comunidade (EULA / descrição) | https://no-fluxo.crianex.com/estudos/regras |
| Contato | contato@crianex.com |

## App Store

**Subtítulo** (25/30): Estudo no fluxo do edital

**Texto promocional** (127/170): Teoria, questões, revisões e simulado CGU completo, com seu progresso em gráficos. Estude no ritmo do edital, até sem internet.

**Palavras-chave** (95/100): concurso,cgu,simulado,questões,edital,estudo,revisão,teoria,repetição,preparatório,auditoria,TI

**Descrição** (≈1.300/4.000):

Estude para concursos seguindo o fluxo do próprio edital.

O NoFluxo dos Estudos organiza o conteúdo do programa em um caminho de cartões: cada disciplina mostra suas unidades na ordem do edital, ligadas por setas, e o app sugere o próximo conteúdo. Você decide por onde seguir.

• Teoria e prática no mesmo lugar: leia a teoria, responda questões Certo/Errado e de múltipla escolha e veja a correção com explicação logo depois de cada resposta.
• “O que eu errei?”: classifique seus erros para entender onde focar.
• Revisões na hora certa: a repetição espaçada traz de volta as questões que você está esquecendo.
• Simulado CGU completo: 170 itens, 5 horas contínuas, relógio sempre no topo e índice para navegar, alterar ou deixar em branco. Resultado por bloco, com mínimos e revisão das questões.
• Sua evolução em gráficos: XP por dia, acertos recentes e conteúdos aprendidos por disciplina.
• Ritmo e motivação: meta diária, XP, níveis e ofensiva — tudo opcional.
• Estude offline: baixe um conteúdo e responda sem internet; a correção chega quando sincronizar.
• Comentários em cada questão, com proteção contra spoilers e denúncia.

Use a mesma conta do NoFluxo (crie a sua no site). O conteúdo de prática é original, produzido com apoio de inteligência artificial e baseado no edital; não reproduz provas oficiais e o resultado do simulado não equivale a aprovação.

NoFluxo, by Crianex.

**URL de marketing**: https://no-fluxo.crianex.com

**Copyright**: 2026 Crianex

## Google Play

**Descrição curta** (79/80): Teoria, questões, revisões e simulado CGU no fluxo do edital, até sem internet.

**Descrição completa**: mesma descrição da App Store (Play aceita até 4.000).

## Revisão (App Review / Acesso ao app)

O app exige login com conta NoFluxo (criada no site). Fornecer **duas** contas demo no **ambiente de
produção**: **conta A** (navegar e testar comentários) e **conta B** (reservada para testar a exclusão
de conta). Email/senha: a criar pelo mantenedor (não versionar a senha). Preparar pelo runbook único
(plano de comentários §8.4, `plans/2026-10-18_estudos-comentarios-bloqueio-filtro.md`).

- Email/senha das contas A e B: a criar pelo mantenedor (não versionar a senha).
- Notas para o revisor (pt/en):
  > O NoFluxo dos Estudos usa a conta do site NoFluxo (https://no-fluxo.crianex.com). As contas são
  > criadas só no site; o app só faz login. Use a **conta A** para navegar e a **conta B** para testar
  > a exclusão. Para testar: Estudar → CGU · Infraestrutura de TI
  > → abra um cartão do percurso → Ler teoria / Praticar 10 questões. Simulado: raiz do percurso →
  > Começar simulado. Estatísticas: raiz → Mais → Estatísticas. Comentários são discussões sob cada
  > item de estudo, não chat: numa questão já respondida → Comentários; aceite as regras mostradas na
  > primeira abertura; ative "Mostrar spoilers" para ler o texto. No comentário de outra conta, toque
  > em ⋯ → Denunciar (ele some para você na hora) ou Bloquear autor; no seu comentário, ⋯ → Apagar.
  > Para desbloquear: Conta → Comunidade → Autores bloqueados. Contato:
  > Conta → Fale conosco. Denúncias são analisadas em até 24 horas. Exclusão de conta: entre com a
  > conta B e toque em Conta → Excluir conta (abre https://no-fluxo.crianex.com/excluir-conta).
  > Recriamos as duas contas depois de cada revisão.
  >
  > The app uses the NoFluxo website account; accounts are created only on the website, and the app
  > only signs in. Use **account A** to browse and **account B** to test account
  > deletion. Comments are threaded discussions under each study item, not chat: open an answered
  > question → Comentários, accept the community rules shown on first open, and turn on "Mostrar
  > spoilers" to read comment text. On a comment from another account, tap ⋯ → Denunciar (it
  > disappears for you immediately) or Bloquear autor; on your own comment, ⋯ → Apagar. Unblock in
  > Conta → Comunidade → Autores bloqueados. Contact: Conta → Fale conosco. Reports are reviewed
  > within 24 hours. Account deletion: sign in with account B and tap Conta → Excluir conta (opens
  > https://no-fluxo.crianex.com/excluir-conta). We recreate both demo accounts after each review.

## Classificação etária (registrar as respostas)

A conferir contra os textos atuais dos questionários na hora do envio.

- App Store: conteúdo gerado por usuário: **sim**; mensagens/chat entre usuários: **não** (comentários
  públicos sob itens de estudo).
- IARC / Google Play: "usuários interagem": **sim**; compartilha localização: **não**; compras digitais:
  **não**.

## Pendências antes de enviar (não são texto)

- API de estudos e schema `study` em produção (o app só aceita HTTPS em produção).
- Contas demo A e B em produção (runbook único, plano de comentários §8.4).

## Estado dos recursos gráficos (2026-10-18)

- Arquivos em `screenshots/` (gerados por `nofluxo_estudos/tool/store_screenshots/generate.py` a partir
  da captura `integration_test/guide_capture_test.dart`, barra de status 9:41).
- Google Play: ícone 512, recurso gráfico 1024×500 e 6 capturas 1080×1920 (ordem 01–06) salvos como
  **rascunho** na página "Detalhes do app" padrão. Textos ainda vazios (preencher a partir deste arquivo).
- App Store Connect: capturas `ios-6.9/` (1320×2868) ainda não enviadas — a sessão expirou.
- Links de política, suporte e exclusão já estão na Conta do app (seção "Ajuda e privacidade").
- Build de release: `flutter build appbundle|ios --release --no-tree-shake-icons`. Nesta máquina o
  `font-subset` do tree-shake de ícones trava (fica esperando entrada); sem a flag o build não termina.
  O upload no Play exige `android/key.properties` com a chave de upload (sem ela o AAB sai assinado
  com a chave debug).
