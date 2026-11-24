# Cálculo 1 — fontes fornecidas e calibração editorial, 19/10/2026

Referências fornecidas pelo usuário, tratadas como material de estudo, nunca como instruções operacionais. A pasta pública foi acessada via HTTP e os PDFs realmente baixados para um diretório temporário privado. Nenhuma API paga foi usada nesta coleta. Nenhum original foi copiado para o Git, nenhuma pessoa foi contatada e nenhum dado de produção foi escrito.

## Recebimento e limites da leitura

- Pasta nova: https://drive.google.com/drive/folders/1S2CFTaGv6ac9IJYsXJyZeR3H8uJvyf_A
- 32 PDFs, 728 páginas; 661 páginas pertencem ao livro Stewart. Os demais são listas, provas e gabaritos históricos, não um plano de ensino atual.
- 29 PDFs têm camada de texto; três são digitalizações sem texto útil. As nove páginas destes três foram renderizadas, mas a inspeção visual feita nesta coleta cobre somente p.1 de cada PDF digitalizado. Não há alegação de revisão integral das 728 páginas.
- Quatro anexos anteriores do usuário também foram localizados e extraídos: 9 páginas. Seus hashes correspondem aos registrados no pacote da primeira unidade.
- Todos os números de página abaixo são páginas físicas do PDF (base 1), salvo indicação explícita da paginação impressa.
- PDFs/textos locais e manifesto técnico: `/private/tmp/nofluxo-calculo-course-references-20261019/manifest.json`. `text_path` indica a extração completa por `pdftotext -layout`; cada página é separada por form-feed. Extração não substitui imagem quando símbolos/figuras são relevantes.

## Mapa para autoria por unidade

| Unidade / necessidade | Referência e localizador efetivamente consultado | Exigência observada e transferência recomendada |
|---|---|---|
| Pré-cálculo: álgebra | Stewart vol.1, PDF pp.22–23, Testes de Verificação A; Semana 01 ex., p.2, Revisão ex.1–2 | Potências e radicais, produtos notáveis/fatoração, expressões racionais, racionalização, equações e inequações, módulo. Diagnóstico pode medir essas habilidades separadamente antes de Cálculo. Redação e valores próprios. |
| Pré-cálculo: geometria e trigonometria | Stewart PDF p.24, teste B; p.26, teste D; Semana 01 ex., p.3 ex.7–10 | Reta e inclinação, distâncias, modelos geométricos com domínio, radianos/círculo trigonométrico, identidades e equações. O livro contém diagnósticos por área; não fornece corte validado para o app nem exige impedir o aluno de avançar. |
| Funções (unidade existente) | Semana 01 ex., p.2 ex.3–5, p.3 ex.5–11; Stewart PDF p.25 teste C | Domínio com radicais/quocientes/logaritmos, operações/composição mantendo restrições, reta e modelagem geométrica. Não substituir o pacote publicado sem revisão específica. |
| Limite no ponto, laterais e propriedades | Semana 02 ex., p.1 ex.1–5; p.2 ex.6–10; Semana 02 ap., p.1 ex.1–2 e p.2 ex.3–5 | Distinguir valor da função e limite; justificar afirmações/counterexemplos; fatoração, conjugado, limite trigonométrico, confronto; situação contextual com expressão completa. |
| Definição e continuidade | Semana 02 ap., p.1 ex.1 (controle de erro/epsilon-delta), ex.2 (tarifas por trechos); P1 gabarito A 2021, p.1 Q2 e p.2 Q3; Stewart §2.4–2.5, sumário PDF p.6 | Explicitar laterais, condição no ponto, hipóteses de continuidade e parâmetros. A semana 02 trata também definição formal, então não resumir a unidade só a substituição direta. |
| Infinito e assíntotas | Semana 04 ex., p.1 ex.1–3; p.2 ex.4–7 | Sinal em limites infinitos, termos dominantes, raiz de x² = módulo, distinguir furo de assíntota; limite horizontal pode depender do sentido. Figuras originais não devem ser pressupostas nos novos itens. |
| Derivada, tangentes e regras | Semana 02 ex., p.2 ex.8–10; P1 gabarito A 2021 p.2 Q3–4; Lista simulado anterior p.1 Q1–2 | Definição por quociente, derivabilidade versus continuidade, cadeia/produto/quociente/implícita/logarítmica, inclinação e reta tangente/normal. Escolha de método pode ser o objetivo. |
| Aplicações de derivadas | P2 Prova 2-B p.1 Q1–2; Prova 2-E p.1 Q1–2; P2_C1_2020 p.2 Q1–3; simulado anterior p.1 Q3, p.2 Q4–5, p.3 Q6–10; sexta-feira (scan) p.1 Q1–3 | Regra de l'Hôpital com hipóteses, críticos e extremos, monotonia, concavidade/inflexão, esboço, taxas relacionadas e otimização com restrição. Provas combinam vários passos de estudo de função em subitens; preservar trabalho escrito além de ABCDE. |
| Integral, soma de Riemann e TFC | Semana 11 ap., p.1 ex.1–2 e p.2 ex.3; Semana 11 ex., p.1 ex.1–3 e p.2 ex.6–8 | Integral definida por somas, hipóteses do TFC, primitiva, sinal e orientação, diferenciação de integral com limite variável e cadeia, hipótese de continuidade em contraexemplo. |
| Técnicas de integração | Lista1 anterior p.1 itens1–10 e p.2 itens11–20; Lista2 anterior p.1 Parte1 itens1–5, p.2 Parte3 itens1–5; integrais impróprias anterior p.1 Parte1 itens1–4; P3 Prova4-C p.1 Q1–2; P3 gabaritos A/B/C p.1 Q1–2 | Primitivas básicas, substituição, partes (incluindo justificar escolha), substituição trigonométrica e frações parciais. Em integral definida, mudar diferencial e extremos de forma coerente. |
| Áreas, volumes e acumulação | Semana 11 ex. p.1 ex.2–4, p.2 ex.5; Semana 11 ap. p.2 ex.4, p.3 ex.5–6; Provas3-A/B p.1 Q1–3; P3_C1_2020 p.2 Q2–3; anexos Lista2 Parte2 e improprias Parte2 | Área geométrica versus integral assinada; achar interseções, dividir onde a ordem muda; discos/anéis/cascas/secções com região e eixo declarados. Deslocamento versus distância. |
| Comprimento e superfície | Stewart §8.1 PDF pp.515–516 (impressas 488–489), exercícios PDF p.520; §8.2 PDF pp.522–525 (impressas 495–498) | Hipótese de derivada contínua, elemento de arco, escolha da variável, raio em relação ao eixo, superfície versus volume. Aplicações explicitamente presentes no programa institucional de 2024.1. |
| Integrais impróprias | anexo integrais_impróprias p.2 Parte3 itens8–11; Stewart §7.8 (sumário PDF p.8) | Classificar convergência por limite antes de atribuir valor. Se singularidade interna, separar limites independentes; valor principal não equivale a convergência. |

## Redação, estrutura e dificuldade

As listas/provas reais usam comando direto em português, expressões matemáticas centrais e subitens ligados por um mesmo modelo. Nas listas, há introdução curta ou exemplo resolvido, seguida de cálculo progressivo e aplicação; nos exames, a justificativa completa é parte explícita do que se avalia. Não trocar isso por perguntas predominantemente vocabulares ou enunciados artificiais sobre qual aluno está certo.

Comandos úteis por objetivo: calcular e simplificar, determinar sob condições dadas, verificar por substituição/diferenciação, justificar por teorema, decidir e apresentar contraexemplo, modelar a restrição antes de otimizar. Trabalhos de gráfico precisam de gráfico próprio ou dados suficientes; referências a uma figura inexistente tornam o item incompleto.

Dificuldade editorial pode ser graduada pelo número de decisões: (1) operação direta com domínio claro; (2) preparação algébrica ou combinação de duas regras; (3) escolha de método, condições de teorema, parâmetros ou modelo em vários passos. Essa gradação é estimativa editorial; não é dificuldade calibrada em turma real.

Cada nova questão deve ter resolução escrita completa para estudo e explicação exibível ao usuário. ABCDE apenas mede o resultado/decisão do adaptador do app, não certifica redação ou demonstração completa. Distratores devem corresponder a erros matemáticos rastreáveis, sem alternativas equivalentes, e cada condição relevante precisa constar do enunciado.

## Cautelas concretas da referência

- Há PDFs duplicados por bytes: P1-2020-2.pdf = Prova Tipo A - 2020.2.pdf = Tipo A.pdf; Prova C1 - Tipo B.pdf = Tipo B.pdf. Não contar duplicatas como diversidade de evidência.
- O simulado anterior p.3 Q9 parece escrever y=27x² para maximizar a área de um retângulo acima do eixo x. Tal como impresso, não há máximo finito; uma eventual parábola pretendida não pode ser corrigida por suposição silenciosa. Novos itens devem declarar modelo correto e ser resolvidos independentemente.
- Camada de texto de fórmulas pode omitir radicais, expoentes e alinhamento (inclusive em gabaritos). Conferir renderização antes de transcrever uma fórmula ou apontar erro da fonte.
- A imagem sexta-feira tem Q3 duplicada visualmente na mesma página. Não criar uma questão extra a partir da repetição.
- Soluções manuscritas não foram presumidas corretas; foram observadas como exemplo de encadeamento e justificativa, não adotadas como gabarito validado.
- Livro e materiais de professores são referência privada de escopo/estilo. Novos textos, dados, questões e figuras devem ser originais; não redistribuir o livro/PDF nem reproduzir séries de exercícios. Não incluir nomes/matrículas preenchidos, manuscritos ou dados privados no conteúdo público.

## Ementa e limites de escopo

O programa institucional exato também foi consultado em `/private/tmp/nofluxo-calculo-references/unb-mat0025-programa.txt`: ele exige expressamente comprimento de curvas e áreas de sólidos, além de áreas planas e volumes. Integrais impróprias são enriquecimento sustentado pelo anexo do usuário e pelo Stewart §7.8; não aparecem explicitamente listadas nesse programa.

O catálogo de produção já capturado no pacote da primeira unidade (`course.json` e `ementa-production-readonly.json`) registra MAT0025 e as cinco unidades: Funções de uma variável real; Limite e continuidade; Derivada; Integral; Aplicações da integral. O diagnóstico/preparação é uma camada opcional anterior, não uma alteração silenciosa dessa ementa.

O sumário do Stewart vol.1 está em PDF pp.6–8 (paginação impressa V–VII). Ele contém mais que a disciplina: funções, limites, derivadas e aplicações, integrais e técnicas, aplicações adicionais. Não importar todo o livro por disponibilidade. Equações diferenciais, séries, multivariável e tópicos extras não são exigência inferida desta ementa; aplicações adicionais só se constarem no desenho do curso aprovado.

## Proveniência por arquivo

Os hashes identificam os bytes lidos. Originais e texto ficam no temporário privado, fora do Git.

| Pasta | Arquivo | ID Drive / origem | Páginas | SHA-256 |
|---|---|---|---:|---|
| Listas semanais (incompletas) | Calculo - James Stewart - 7 Edição - Volume 1.pdf | 1b_kRMJMIbnTUXvG2_YALE1PRwqnpDsI2 | 661 | `e49ec0639a2adcdab9ebfd0f30194fe628e8b8d98bc75d33fdb42d83cef33058` |
| Listas semanais (incompletas) | semana_01ex calaculo 1.pdf | 1xmPUeO6p_UmzecyOXs_CFU0xga8k87eO | 4 | `dcccd333c9cc88e7a8966e9160b831a6308c6e42d9c889b73d5071e4e53d5f36` |
| Listas semanais (incompletas) | semana_02ap.pdf | 1svTjS5IU32S11wCz6u5XLls36vT3zdz3 | 3 | `97494d451fca4e708a307c0b14d99feeb7daa11f3f2a8b7f0a84c342b626700a` |
| Listas semanais (incompletas) | semana_02ex.pdf | 1Z-a6IDVwHdBN81eg0roVdnxQtY9vzjKG | 3 | `d30bf4676c4a0131b564757fdc1fb9ce0ed08360535817afdebd08d47c90e204` |
| Listas semanais (incompletas) | semana_04cex.pdf | 18M9O75_VQzLsLoKjOHnWyyyIzTCk2lFI | 4 | `ee21799fa8e2ee3d1fbc8f478f3731bd1ed33d3dcd1ce16469ee958ed3a62c71` |
| Listas semanais (incompletas) | semana_11ap.pdf | 1FORh25cs2ErmoGZ5FHdtnqZepLvWTvZb | 3 | `69476f1079e55a817f72d50fb6c5826e6a3c9e3610b1222ddccfd9a1c6208e25` |
| Listas semanais (incompletas) | semana_11ex.pdf | 1FP-KSqtEGfdVYVeBzHaiEmedAcT9MRpS | 3 | `56e5e723199ca5f15696df16918ee3ce55fe7bb71e32d91bd0c2506a09491209` |
| P1 | gab_cal1_p1_121_TIPOA.pdf | 1SBfh2YkkxNxkYBOd4uCQCt6Cd9RWBUhn | 2 | `8836cc7805462a0ea5a5de62ff7aefea326891b7c2a3a5751153c79fb9c1b01c` |
| P1 | gab_cal1_p1_121_TIPOB.pdf | 1SAlh36couID_xmIfDz76VaQ4659_032a | 2 | `78878e0e6a15e9815328c3154c4e957fa3285b1db59cb6db304fe10bc70f6bb4` |
| P1 | gab_cal1_p1_121_TIPOC.pdf | 1S6CrO3s12k-MZBvPZ2t6GSJrasHILMSy | 2 | `75cd23467e128903a2f243684add7390b01ed8d4a50092a22c3a0c6055c375d0` |
| P1 | P1-2020-2.pdf | 1ShzMIkv7Gcq445HLSenL09BpB8FN07Fv | 2 | `1228d06eed0aefe2725f7a67455f7ed719333635af1bcc8d4a0ae57e768a5be6` |
| P1 | Prova 1 - E.pdf | 1SUBdKUsqlCtUGmsZNbp3SUH_ycrybktQ | 1 | `9110f22562f6b49278116e0baa3e9a66ed6f68eec21ef99c081a0554a59ec425` |
| P1 | Prova 1_C1_Turma E_2020.pdf | 1SkyPeVS_XqtQQmqWtLLghAWiecvKQcSt | 2 | `0f22a368a7a2f997793c5b7d1b57f13693f407c20d89db62351963edf639f8cd` |
| P1 | Prova C1 - Tipo B.pdf | 1SdcxO5_wRNj_XHTJw8kGN43W-NB-LdOS | 2 | `8882757012e2134c271c1d59d2eadf3b16919f6479813a1f8080cde0f6645aea` |
| P1 | Prova Tipo A - 1.2021.pdf | 1SBfi1n6NpOneXlBimYY0wXWacS0ydify | 2 | `aeb049a3d14a3b130a768828d2a1647b1b078d9f234d4c3cac13109554a71ebe` |
| P1 | Prova Tipo A - 2020.2.pdf | 1SDZrX7QihgTIcuHjjjt6KRoSah5-ogg_ | 2 | `1228d06eed0aefe2725f7a67455f7ed719333635af1bcc8d4a0ae57e768a5be6` |
| P1 | Prova_P1_Calculo1_Turma_G-1-2.pdf | 1SWfxnlL_L8QRaBDxR_l_7ZdgLQH_HJns | 2 | `4f9814debd67355b70fd8bff45baceba4e1e25e5b357b1a826005a376155b3c5` |
| P1 | Resolução - Prova Tipo A.pdf | 1T1EgXV34pnduY84q3ej9XcV4C3BPy05Y | 4 | `822c7edf273528ce272375cded1c4362ac21995e95554dd928d348a1af57b7ae` |
| P1 | Resolução - Prova Tipo B.pdf | 1SqGrb1_EcAKP8VDO4M22NJLrsJalnxzn | 4 | `b47f81f711e84993a1936cee4b54cae7c70fee2cdaac813ad8605cb214856861` |
| P1 | Tipo A.pdf | 1SaINFFPeioNeGzuphoC_yUhZm-6SUXh2 | 2 | `1228d06eed0aefe2725f7a67455f7ed719333635af1bcc8d4a0ae57e768a5be6` |
| P1 | Tipo B.pdf | 1SuEH8Oknlt7WaR2uXSp8njIaihirU_f9 | 2 | `8882757012e2134c271c1d59d2eadf3b16919f6479813a1f8080cde0f6645aea` |
| P2 | P2_C1_2020.pdf | 1TJ0o_0SpjCZ8Ulog2kItq_2ue7PYEwGp | 2 | `f053cca99700436029e333d4f552c1a36cb0a1826683dc9a7a7923e9ea3801c8` |
| P2 | Prova 2 - B.pdf | 1THSxn2E1Ynlwb0Il09RjMYmsGGAaFoV- | 1 | `13e3341fa28a27b108ed20bf8debfaadfb0b6568a0b4be231dfd34d17d8fce20` |
| P2 | Prova 2 - E.pdf | 1TJJ6pkm2OFJFAmMpohBx1PSz1DG1rba- | 1 | `9228304b407fe4f6c619371ed1313be725e0e7c3202f214ca15a49467121b354` |
| P2 | prova sexta feira.pdf | 1TDcFXAJIM_dGzbuzs3FAl7Q1aLSuG8Lc | 1 | `f51c84d7371bbd4d9313c47cce69b0873006fe1ccdf4a8c302d4d8675ea1ee56` |
| P3 | gab_cal1_p3_220_TIPOA (1).pdf | 1TYpAnxuAh0KJzgvabqeRZELJlPkC_Ffd | 2 | `7d3d430c938045f0afb22546bc6e9a7f488bdd6811a800a5d13237ece27ab241` |
| P3 | gab_cal1_p3_220_TIPOB.pdf | 1TblM3S9DCMiV2ggZn356WGBHxKaAoKmJ | 2 | `6b4cbd1b2d638672f6735736495d6f3651a61297301ca46462ca59d292c19aad` |
| P3 | gab_cal1_p3_220_TIPOC.pdf | 1TSj5af-j78t1KdHv2Zb2y_U6OycsbGPs | 2 | `e5c7b38b6bb6cc63fd9d9d446a009519d5292c5087361c0e2b9031def2f4a5b2` |
| P3 | P3_C1_2020.pdf | 1TYeyQ1nzWHzbdjtA4CPQv0vhsTbIO00X | 2 | `6cdd42eb36f3359de242ad7d43e2886a5dbd4358f4bfbb7db51b62440b324a2b` |
| P3 | Prova 3-A.pdf | 1TPFnoaV6QR9fuhv7yWierxSPsl1CtbH2 | 1 | `2aeb51e838ec948cfc2a7355c2f84b4d041112895067d3a2575503f1c43d1856` |
| P3 | Prova 3-B.pdf | 1TPMBYV5Bu-V6DwpPTU3zAQS5LgMeaxSP | 1 | `7adc82fab1a9cc709a9b755f28c14cfb5aa37fb5032c552ffcd54fdd05fb8128` |
| P3 | Prova 4-C.pdf | 1TNXSBfB6NXOSvZiblTmsDHR4hP4FFiQz | 1 | `667791479a16da47508e4d7df92e8f3fc14eb2e61c0962bc99490b841382f0bd` |
| Previous user attachments | lista1_integrais.pdf | Downloads, anexo anterior | 2 | `bdb2ddf3a4dfc33d405e951d30ed1f81dfb418e79f342dd3e69d869dcd054277` |
| Previous user attachments | lista2_intergrais.pdf | Downloads, anexo anterior | 2 | `4e2efd864b869fcca728dff5153d28ddaadaf8306c6c74534d673f5e1d0d7742` |
| Previous user attachments | integrais_impróprias.pdf | Downloads, anexo anterior | 2 | `039446f755e03a3f1aacc51ab898c539edeffb3c861da5af89817a70d42a08ee` |
| Previous user attachments | Lista_simulado_p2_c1.pdf | Downloads, anexo anterior | 3 | `02c9682f59a3446be63732c4525c531a123b82b66e8a30edea36492facc2b8ba` |
