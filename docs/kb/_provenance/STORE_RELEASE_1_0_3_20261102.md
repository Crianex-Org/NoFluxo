# Estudos 1.0.3 (24) — entrega para lojas, 02/11/2026

O mantenedor autorizou commit, push e implantação nas lojas nesta conversa.
A branch `codex/estudos-store-1.0.3` integra as correções revisadas
`9ead96282` (carregamento/sessão) e `33e2fd64a` (leitor/explicações),
preservando a base de onboarding/produção `481130d7d`.
A integração não altera novamente a API de estudos ou o conteúdo publicado.

## Pré-voo observado

- Repositório remoto verificado: `Crianex-Org/NoFluxo`, privado.
- App Store Connect `6823291030`, bundle `com.crianex.nofluxoEstudos`, equipe `76MU4893XR`:
  1.0.2/build 23 publicado (`READY_FOR_SALE`); build 24 ainda não existente.
- Google Play `com.crianex.nofluxo_estudos`: production configurado em 23 (1.0.2),
  bibliotecas com builds 20/21/23. A edição temporária de consulta foi descartada.
- Próxima entrega: 1.0.3+24. Ambiente público de produção e assinatura existentes,
  copiados apenas para arquivos ignorados; nenhum segredo rastreado.
- Novas notas pt-BR em `nofluxo_estudos/scripts/release-notes/1.0.3.pt-BR.txt`.

## Validação e limites

As regressões comportamentais e evidências nativas estão em
[carregamento](LOADING_RECOVERY_20261102.md) e [leitor](READER_SURFACES_20261102.md).
A aceitação visual iOS passou; o novo cenário de leitor Android permaneceu
não verificado: o emulador falhou na prontidão matemática tanto na base quanto
na correção, antes das asserções visuais. Não confundir compilação assinada
com aceitação visual Android.

A skill do repositório `testes-acompanham-codigo` foi executada entre a base
481130d7d e esta entrega. Seu matcher não cobre Dart; os testes Flutter alterados
e executados são a evidência comportamental. Alterar somente os literais de versão
não introduz novo comportamento; a suíte existente verifica sua consistência.
Os 29 testes Python dos builders/fluxos de loja passaram. A validação final da
fonte integrada passou no analyzer (sem issues) e em 383 testes Flutter, com quatro
skips conhecidos por bancos editoriais ausentes.

`kb:check` continua com os mesmos 601 erros históricos do checkout recuperado.
`kb:snapshot` foi tentado e recusou os links ausentes; o snapshot global não foi
renovado. Essas falhas não são novas nem prova de falha do aplicativo.

Builds validados e recibos de cada plataforma ficam fora do Git em
`nofluxo_estudos/.releases/1.0.3+24/`. O recibo final sanitizado desta entrega
registra SHA de fonte, hashes dos artefatos, resultado de upload e releitura das lojas.
Apple requer revisão antes da disponibilidade pública; esta entrega solicita
liberação automática após aprovação. Google solicita production/100%, respeitando
`ERROR_IF_IN_REVIEW` e sem cancelar revisão anterior.


Durante a submissão Android, o CLI parou antes de acessar a API Play porque
`manifest_identity` não projetava `version_name`, exigido pelo fluxo de produção.
O parser agora lê esse valor do manifesto assinado e rejeita ausência/valor vazio;
a regressão demonstrou `KeyError` antes da correção e passou depois.
O AAB já validado é reutilizado; nenhuma fonte Flutter foi alterada por essa correção.

O primeiro upload Android foi aceito na edição temporária, mas o CLI encontrou
uma segunda incompatibilidade antes do commit: `package` era duplicado entre
os kwargs do recibo e a identidade validada. A edição foi descartada sem commit.
A fixture agora inclui a identidade real completa, reproduziu a falha e passou
após remover o kwarg redundante; o hash do AAB permanece o mesmo.


## Pós-voo das lojas

As duas submissões foram aceitas. Releitura independente confirmou Apple 1.0.3,
build24 `VALID`, versão `WAITING_FOR_REVIEW` e `AFTER_APPROVAL`; Google production
24 (1.0.3), status de rollout configurado `completed`, com SHA256 idêntico ao AAB
local. O commit Google foi aceito com `changesNotSentForReview=false` e
`ERROR_IF_IN_REVIEW`. Isso não comprova aprovação Google ou disponibilidade pública.
Apple também depende da revisão antes da liberação automática.

[Recibo sanitizado com hashes, fonte e estados](../../nofluxo-dos-estudos/store/release-receipt-20261102-1.0.3.json).
Nenhuma alteração de biblioteca Flutter ocorreu entre a fonte do AAB e do IPA;
os commits posteriores ao build Android alteraram somente ferramentas de release
e evidência documental. Ambas as árvores de fonte do aplicativo estavam limpas.
