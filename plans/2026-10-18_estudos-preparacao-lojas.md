# Preparação para as lojas: páginas legais, ajustes do app e capturas

Data: 2026-10-18. Pedido do mantenedor: política de privacidade e página de suporte revisadas a
fundo, ajustes do app para publicação, conta demo e capturas das lojas (Appllama como referência).

## Fatos (inventário de dados por subagente, evidência file:line no relatório da sessão)

- App só faz login (conta NoFluxo criada no site), sem cadastro; Supabase Auth (email/senha).
- Servidor (schema `study`, só `service_role`): sessões, tentativas, cartões FSRS, feedback de erro,
  leituras, simulados, comentários (1–2000 chars, pseudônimos para outros alunos, denúncia e
  moderação), telemetria diária por seção/código (UUID aleatório por instalação; retenção 30/180 dias).
- Aparelho: SQLite não criptografado (cache, fila, preferências), sessão no Keychain/Keystore.
- Sem SDK de analytics/crash/anúncios; sem localização, contatos, fotos, câmera, microfone, IDFA.
- Sem IA sobre dados do aluno no caminho do app (IA só na autoria offline de conteúdo).
- Lacunas que esta etapa NÃO resolve (planos próprios): exclusão de conta/dados (tabelas imutáveis
  sem cascade), bloqueio de usuário e exclusão do próprio comentário (Apple 1.2), API de estudos sem
  deploy/HTTPS (`backend/src/studies-http.ts` presa a localhost), schema `study` ausente em produção.

## Mudanças

1. Site (`frontend/src/routes/estudos/privacidade`, `.../estudos/suporte`, prerender, sitemap):
   política específica do app em pt-BR (controlador Crianex, contato contato@crianex.com, dados,
   finalidades, bases legais LGPD, compartilhamento — operadores de infraestrutura/Supabase —,
   retenção, direitos do titular e como exercê-los por email com prazo de resposta, segurança,
   comentários públicos pseudônimos, telemetria obrigatória, crianças, alterações) e página de suporte
   (contato, FAQ, como pedir exclusão, como denunciar comentário, aparelhos de métricas). Só promete o
   que o sistema faz hoje; exclusão é por pedido, sem prazo automático inventado.
2. App (`nofluxo_estudos/`):
   - `applicationId` Android → `com.crianex.nofluxoestudos` (namespace Kotlin inalterado);
   - nome exibido "NoFluxo dos Estudos" (iOS `CFBundleDisplayName`, Android `android:label`);
   - iOS só iPhone (`TARGETED_DEVICE_FAMILY = 1`);
   - `AppConfig`: além do local atual, aceita produção `https://` (host qualquer, sem userinfo,
     query, fragment ou path) — nunca `http` remoto; teste cobrindo aceitar/recusar;
   - assinatura de release Android via `android/key.properties` (fora do Git) com fallback debug só
     quando ausente e aviso; `.gitignore` cobre `key.properties`/`*.jks`;
   - versão de telemetria lida de `package_info`? Não: sem dependência nova — constante única
     `appVersion` compartilhada com o pubspec (teste de paridade).
   - `.env.production.example` com placeholders.
3. Capturas: telas reais do simulador iOS com moldura e título curto (pt-BR), tamanhos das lojas
   (iPhone 6,9" 1320×2868; Play 1080×1920 + feature graphic 1024×500 + ícone 512), estilo do app;
   envio aos consoles via Chrome após conferência visual.
4. Conta demo: criação em produção é feita pelo mantenedor (política do agente); entrego dados
   sugeridos e textos de App Review/Acesso ao app.

## Verificação

`flutter test`/`analyze`; build release Android e iOS sem assinatura de distribuição local;
`npm run check`/build do frontend; revisão adversarial das páginas (precisão vs. código, LGPD,
requisitos Apple/Google) por subagentes; conferência visual das páginas e capturas.

## Revisão

Autorrevisão inicial; páginas revisadas por subagentes antes de concluir.
