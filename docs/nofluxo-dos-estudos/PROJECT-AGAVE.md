# Project Agave — identidade do app de estudos

Pedido aceito em 04/11/2026: renomear o app e suas referências para **Project
Agave**, preservando o design system existente (DEC-STUDY-031). Este documento
registra implementação e verificação locais; não é recibo de publicação.

## Superfícies

- Nome no Android/iOS, título do app e rótulo acessível da marca.
- Wordmark PROJECT AGAVE em Permanent Marker, com o mesmo peso, tracking e cores.
  A linha descritiva da entrada passa de “dos Estudos” a “Estudos”.
- Entrada, cadastro, consentimento social/comunidade, conta, exclusão e introdução
  aos percursos. “Dias no fluxo” passa a “dias de estudo”.
- Suporte, privacidade e regras públicas do app; títulos/SEO, navegação e imagem
  de compartilhamento usam a identidade do app. Páginas compartilhadas passam a
  distinguir o site acadêmico NoFluxo do app Project Agave.
- Textos e templates de arte das lojas, sem alterar recibos ou notas históricos.
  A seleção do IPA deixa de depender do nome do arquivo: exige um único artefato
  e conserva a validação de assinatura, bundle e versão existentes.

## Compatibilidade e desenho

As cores, tokens, fontes, formas, navegação, animações e ícone de percurso são
preservados. A marca é um elemento gráfico: FittedBox no Flutter e dimensões
físicas existentes no cabeçalho web mantêm o nome completo visível quando o
texto de leitura é ampliado. Links de suporte permitem quebra para não transbordar.

Os IDs `com.crianex.nofluxo_estudos` e `com.crianex.nofluxoEstudos`, esquema
OAuth, canal Apple, chaves do armazenamento seguro e banco local continuam
iguais. O nome de pasta/pacote Dart também permanece técnico; não é exibido como
marca. URLs existentes continuam funcionais. Não foram criados domínios, contas
ou cadastros novos, nem alteradas políticas de exclusão ou versões de consentimento.

## Verificação e distribuição

Prévia nativa sintética: entrada, cadastro, cancelamento de consentimento,
autenticação simulada, conta e logout, em claro/escuro e texto 200%. Não usa
credenciais nem dados de alunos reais. Evidências em `output/project-agave-20261104`.
Screenshots de simuladores verificam composição; não medem FPS em dispositivo físico.

A próxima identidade de build foi preparada como **1.0.6/build27**. O envio
1.0.5/build26 e seu monitor de revisão permanecem separados desta mudança. Nomes
nas lojas e telas de consentimento hospedadas por provedores só mudam depois
de atualização externa verificada; este trabalho não cancela a revisão existente.
