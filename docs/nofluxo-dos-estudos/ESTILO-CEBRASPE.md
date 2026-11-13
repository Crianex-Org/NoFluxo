# Guia de estilo Cebraspe para autoria de questões — NoFluxo dos Estudos (CGU 2026)

Pesquisa feita em 2026-10-16. Fontes primárias: cadernos de prova, gabaritos definitivos e
"justificativas de alteração de gabarito" baixados do CDN oficial do Cebraspe
(`cdn.cebraspe.org.br`) e lidos página a página. Classe de evidência: **li as provas e os
gabaritos oficiais**; as regras abaixo são indução a partir de cerca de 400 itens observados, não
um manual oficial do Cebraspe (que não é público).

## 0. Correção de premissa e contexto

- **CGU 2012 não foi Cespe.** Os concursos da CGU de 2004, 2006, 2008 e 2012 foram da **ESAF**,
  e o de 2022 foi da **FGV** (lista da PCI Concursos: https://www.pciconcursos.com.br/provas/cgu).
  Não existe prova "CGU Cespe" para usar como modelo direto.
- A imprensa especializada informa que o **Cebraspe foi contratado** para o concurso CGU 2026
  (Auditor Federal de Finanças e Controle, 60 vagas). Segundo as notícias, o edital sai até
  24/12/2026 e as provas cerca de dois meses depois
  (https://www.estrategiaconcursos.com.br/blog/concurso-cgu-2026-cebraspe-e-a-banca/).
  Formato (C/E ou múltipla escolha) e regra de pontuação **só ficam confirmados com o edital**.
- O análogo mais próximo encontrado é a **CGE-RJ 2023 (Auditor do Estado)**: uma controladoria
  com controle interno, auditoria governamental, LAI, anticorrupção, AFO e contabilidade pública.

### Provas analisadas

| # | Órgão / ano / cargo | Formato | Caderno lido | Gabarito / justificativas |
|---|---|---|---|---|
| P1 | TCU 2025 – Técnico Federal de Controle Externo (aplicação 03/08/2025) | C/E, 120 itens (1–50 básicos, 51–120 específicos) | https://cdn.cebraspe.org.br/concursos/TCU_25_TEFC/arquivos/108_TCUTEFC_001_01.pdf (+ `108_TCUTEFC_CB1_01.pdf`) | Gab.: `.../TCU_25_TEFC/arquivos/E53AB5C65454510E881F7667E620F44B6DDD1C083D5175412CF8725A3C9B9C9F.pdf`; Justif.: `.../TCU_25_TEFC/arquivos/017A652501467F6F4E5DDA46B885A2B6D6D9381552EEA3F4566D485F67558A90.pdf` |
| P2 | CGE-RJ 2023 – Auditor do Estado (aplicação 04/02/2024) | C/E, 120 itens | https://cdn.cebraspe.org.br/concursos/CGE_RJ_23/arquivos/925_CGE_RJ_001_01.PDF | Gab.: `.../CGE_RJ_23/arquivos/GAB_DEFINITIVO_925_CGE_RJ_001_01.PDF`; Justif.: `.../CGE_RJ_23/arquivos/CGE_RJ_23_JUSTIFICATIVAS_DE_ALTERAES_DE_GABARITO.PDF` |
| P3 | Banco Central 2024 – Analista, área TI (aplicação 04/08/2024) | C/E, 120 itens | https://cdn.cebraspe.org.br/concursos/BCB_24/arquivos/959_BCB_002_01.PDF | Gab.: `.../BCB_24/arquivos/GAB_DEFINITIVO_959_BCB_002_01.PDF`; Justif.: `.../BCB_24/arquivos/BCB_24_JUSTIFICATIVAS_DE_ALTERAES_DE_GABARITO.PDF` |
| P4 | SERPRO 2023 – Analista, Especialização Tecnologia (aplicação 23/07/2023) | C/E, 120 itens | https://cdn.cebraspe.org.br/concursos/SERPRO_23/arquivos/846_SERPRO_23_001_01.PDF | Gab.: `.../SERPRO_23/arquivos/GAB_DEFINITIVO_846_SERPRO_23_001_01.PDF`; Justif.: `.../SERPRO_23/arquivos/SERPRO_23_JUSTIFICATIVAS_DE_ALTERAES_DE_GABARITO.PDF` |
| P5 | TCE-RS 2025 – Auditor de Controle Externo (aplicação 19/10/2025) | C/E, 100 itens específicos | https://cdn.cebraspe.org.br/concursos/TCE_RS_25/arquivos/2498E3C7584F604DC8E95B1290A88F561AFCEBFE69251C4FD3BD3D6702C38DC9.pdf | Justif.: `.../TCE_RS_25/arquivos/759390851096AB4AEE109937F247FD7D38D3A727C61BCA7E6B3D683D95E784E9.pdf` |
| P6 | PC-PE 2023 – Delegado | **Múltipla escolha (A–E)**, publicada com justificativa para cada alternativa | https://cdn.cebraspe.org.br/concursos/PC_PE_23/arquivos/MATRIZ_955PC_PE_DELEGADO001_00_COM_JUSTIFICATIVAS_ATUALIZADO.PDF | (justificativas no próprio caderno) |

Índice de concursos encerrados: https://www.cebraspe.org.br/concursos/encerrado (página em JS;
os links dos PDFs ficam na página de cada concurso, ex.: `/concursos/TCU_25_TEFC`).

---

## 1. Estrutura

### 1.1 Blocos: comando + itens
- A prova é dividida em **blocos temáticos**. Cada bloco abre com uma **linha de comando** e tem de
  **1 a 6 itens** (o mais comum são 2 a 5). As capas dizem que cada item está vinculado ao
  comando que imediatamente o antecede. **O item herda o recorte (lei, tema, cenário) do
  comando** e não o repete.
- Fórmulas de comando observadas (são intercambiáveis, então vale variar):
  - "Acerca de X, julgue os itens a seguir." / "A respeito de X, julgue os itens subsequentes."
  - "Julgue os itens seguintes, relativos a X." / "Julgue os próximos itens, em relação a X."
  - "Em relação a X, julgue os itens que se seguem." / "No que se refere a X, julgue o item seguinte."
  - Com a norma no comando: "À luz do disposto na Lei n.º 14.133/2021, julgue os itens que se
    seguem." / "Com base na Lei Estadual n.º 7.989/2018, que dispõe sobre ..., julgue os itens a
    seguir." / "..., considerando o CTN, a Constituição Federal de 1988 e a jurisprudência do STF."
  - Com cenário: "Considerando essa situação hipotética, julgue os itens que se seguem." /
    "A partir dessa situação hipotética, julgue os itens seguintes." / "Em relação a essa
    situação hipotética, julgue os próximos itens."
  - Quando há um só item: "julgue o item a seguir" / "julgue o seguinte item" (no singular).
- A numeração é contínua no caderno (1–50 básicos, 51–120 específicos). O item é **apenas o
  número seguido da afirmação**, sem "Assertiva:", sem letras e sem "( ) Certo ( ) Errado".

### 1.2 Texto associado / situação hipotética
- **O cenário vem antes do comando** e fica num parágrafo próprio, recuado. Tem de 4 a 10 linhas
  (cerca de 50 a 120 palavras), em **narrativa neutra no pretérito perfeito**, factual e sem
  adjetivos valorativos.
- Personagens com **prenomes curtos e genéricos** (Caio, João, Antônio) e entes **indeterminados**:
  "determinada autarquia federal", "determinado órgão público federal", "determinado Ministério de
  Estado", "entidade de direito privado cujo capital social é integralmente público". Órgãos reais
  aparecem como pano de fundo neutro ("durante auditoria realizada pelo TCU em determinado órgão
  federal"; "a área de TIC do BCB necessita disponibilizar...").
- O cenário **não entrega a classificação jurídica**. Ele descreve os **fatos** ("devido à
  inviabilidade de competição... contratação direta"; "capital social integralmente público"), e
  o item cobra o enquadramento ("a contratação deve ter sido por dispensa" → E, porque é
  inexigibilidade; "o contrato foi celebrado com sociedade de economia mista" → E, porque é
  empresa pública). **Esse é o padrão mais forte das provas de direito.**
- Cenários numéricos (AFO) trazem dados prontos (RCL, receitas e despesas primárias, juros), e o
  item pede cálculo ou interpretação. Cuidado: os 3 itens desse tipo no TCU 2025 foram **anulados
  por extrapolar o edital** (§4).
- O **cenário também pode ficar dentro do item**: "Suponha que, em [data], João tenha [fato]...
  Nessa situação hipotética, de acordo com o Código Penal, [conclusão]." (CGE-RJ 2023, item 79)
  ou "Considere-se que [fato]. Nessa situação hipotética, é correto [conclusão]." (SERPRO 2023,
  item 66).
- Para remeter ao cenário nos itens: "No caso, ...", "Nessa situação hipotética, ...", "Na
  situação em apreço, ...", "No cenário em questão, ...", "No caso hipotético em tela, ...".
- **O padrão "Situação hipotética: ... Assertiva: ..." não aparece em nenhuma das 6 provas de
  2023–2025.** Ele é associado a provas do Cebraspe de cerca de 2016–2019 (não verifiquei nesta
  pesquisa). **Não use esse padrão**: use o cenário em parágrafo antes do comando ou "Suponha
  que... Nessa situação hipotética, ...".
- Na parte de língua portuguesa e inglês, o texto vem rotulado ("Texto CB1A1"), com fonte e
  "(com adaptações)" no rodapé. Os itens remetem a "segundo período do terceiro parágrafo".

### 1.3 Item
- Tamanho típico: **2 a 4 linhas (cerca de 20 a 55 palavras)**. Mínimo observado de cerca de 8
  palavras ("As autoridades têm a responsabilidade de garantir o acesso à informação." → C).
  Máximo de cerca de 90 palavras, quando o item enumera fases ou programas.
- **Uma proposição julgável por item.** Quando há duas orações (A, mas B; A, logo B; embora A, B),
  **as duas precisam estar certas** para o gabarito ser C. A composição é justamente onde mora a
  pegadinha (§3, T9 e T10).
- O item é sempre uma **afirmação declarativa**, nunca uma pergunta.

---

## 2. Convenções linguísticas

- **Registro**: formal, impessoal, presente do indicativo ou modal normativo ("deve", "pode",
  "é vedado", "compete"). Sem primeira ou segunda pessoa. Termo técnico estrangeiro em *itálico*
  (*accountability*, *stricto sensu*, *backlog*), seguido da sigla expandida no primeiro uso
  ("BPMN (*Business Process Modeling Notation*)").
- **Citação de norma**: "Lei n.º 9.784/1999", "Lei n.º 14.133/2021", "Instrução Normativa
  n.º 5/2017 da Secretaria de Gestão do então Ministério do Planejamento...", "Decreto Estadual
  n.º 46.873/2019", "Constituição Federal de 1988", "Lei de Responsabilidade Fiscal", "Código
  Penal". Use o **"n.º" com ponto** e o ano com 4 dígitos. Na maior parte dos casos, a norma fica
  **no comando do bloco** e o item só diz "a referida lei", "nos termos da legislação brasileira",
  "segundo a LRF", "de acordo com o Código Penal". **"Conforme a legislação vigente" é raro**:
  prefira nomear a norma.
- **Autor ou doutrina**: "Segundo Luiz Carlos Bresser-Pereira, ...", "De acordo com o que
  preconizam os 12 fatores...". Atribuir a um autor é uma forma de blindar itens conceituais
  contra divergência (§4).
- **Marcadores de lógica** usados para compor itens: "embora", "ainda que", "mesmo que", "desde
  que", "uma vez que", "logo", "portanto", "razão pela qual", "por isso", "de forma que",
  "nesse caso". Os conectivos causais e conclusivos (**"logo", "portanto", "uma vez que"**) são o
  gatilho preferido para a inversão ou o falso nexo causal (T6).
- **Absolutos e restritivos** ("apenas", "somente", "exclusivamente", "unicamente", "sempre",
  "nunca", "automaticamente", "independentemente de", "vedada qualquer", "em qualquer hipótese",
  "obrigatoriamente", "necessariamente") aparecem **muito mais em itens E**. Exemplos: TCU 2025,
  itens 51, 57, 88, 96, 100, 101, 105 e 108; CGE-RJ 2023, itens 69, 95, 97, 99 e 119; SERPRO 2023,
  itens 53, 55 e 95. **Mas não é regra cega.** "Um *pod* sempre será executado em um nó" foi
  **C** (BCB 2024, item 82), e vários itens E não têm absoluto nenhum (TCU 2025, itens 58, 73 e
  80). O autor deve **usar absolutos nos dois sentidos**, para que o candidato não acerte por
  heurística.
- **Atenuadores** ("pode", "em regra", "em alguns ambientes", "conforme a natureza dos serviços")
  aparecem com frequência em itens C (TCU 2025, itens 62, 87 e 89). Também devem ser usados nos
  dois sentidos: "pode ser alterado mediante justificativa técnica e aprovação do Legislativo"
  (TCU 2025, item 94) inventa uma possibilidade que a lei não dá.
- **Negativas**: o Cebraspe evita a dupla negação. A negativa aparece como **negação de uma regra
  verdadeira** ("não alcança os atos omissivos" → E; "não se sentem motivadas quando desafiadas"
  → E) ou como **desvalorização** ("é um parâmetro pouco significativo" → E; "sem levar em
  consideração as metas financeiras" → E).
- **Definição no formato "X é Y"**: "Autarquia é entidade descentralizada da administração
  indireta com personalidade jurídica de direito público." (TCU 2025, item 68, C). Itens
  definicionais curtos e corretos existem e **devem existir** para calibrar a prova (§3.2).

---

## 3. Tipologia das pegadinhas (como o item vira Errado)

Cada tipo traz um padrão abstraído (paráfrase, com no máximo 25 palavras, não verbatim), a origem
e o gabarito oficial conferido.

| # | Tipo | Padrão abstraído (paráfrase) | Origem (item, gabarito) |
|---|---|---|---|
| T1 | **Restrição indevida** ("apenas", "somente", "limitando-se") | "Órgão criado na reforma de 1930 atuava *apenas* na União, *sem* influência nos entes federados." | TCU 2025 TEFC, item 51, **E** (P1) |
| T1 | idem | "As recomendações de auditoria *limitam-se* a corrigir desconformidades e tratar riscos." | CGE-RJ 2023, item 69, **E** (P2) |
| T2 | **Extrapolação / absoluto** ("automaticamente", "vedada qualquer") | "A prescrição de restos a pagar extingue *automaticamente* a obrigação, *vedado qualquer* pagamento posterior." | TCU 2025, item 100, **E** (P1) |
| T3 | **Troca de instituto vizinho** | "Contratação direta por inviabilidade de competição → *deve ter sido* por dispensa de licitação." (é inexigibilidade) | TCU 2025, item 73, **E** (P1) |
| T3 | idem (tipos penais) | "Agente que *exige* vantagem em razão da função comete *corrupção passiva*." (é concussão) | CGE-RJ 2023, item 78, **E** (P2) |
| T4 | **Classificação errada a partir dos fatos do cenário** | "Entidade privada com capital *integralmente público* → contrato celebrado com *sociedade de economia mista*." (é empresa pública) | TCU 2025, item 80, **E** (P1) |
| T4 | idem (tipo de controle) | "Ação judicial de obrigação de fazer contra a autarquia, se procedente, resulta em *controle administrativo*." (é judicial) | TCU 2025, item 67, **E** (P1) |
| T5 | **Definição trocada entre conceitos irmãos** | "Princípio da *motivação* = substituir improviso por métodos planejados e testados." (é a definição de *planejamento*) | TCU 2025, item 81, **E** (P1) |
| T5 | idem | "Requisito de *linguagem construtiva* do relatório = evitar detalhes supérfluos e redundância." (é concisão) | CGE-RJ 2023, item 70, **E** (P2) |
| T5 | idem | "Classificação *institucional* da despesa separa dotações em funções e subfunções." (é a funcional) | CGE-RJ 2023, item 110, **E** (P2) |
| T6 | **Troca de agente ou competência** | "*Estados* podem instituir CIDE vinculada à exploração de petróleo em seu território." (competência da União) | CGE-RJ 2023, item 80, **E** (P2) |
| T6 | idem | "Indício de irregularidade no FGTS → fiscal deve oficiar *precipuamente* o Ministério da Fazenda." (órgão trocado) | TCU 2025, item 90, **E** (P1) |
| T7 | **Troca de número, prazo ou quórum** | "Instalar CPI exige *maioria absoluta* de cada Casa, fato determinado e prazo certo." (é 1/3 dos membros) | TCU 2025, item 111, **E** (P1) |
| T7 | idem | "Plano anual de auditoria enviado até 31/12 e publicado até 15/02." (datas alteradas em relação ao decreto) | CGE-RJ 2023, item 55, **E** (P2) |
| T8 | **Inversão de efeito, ordem ou direção** | "Anulação judicial de ato administrativo tem, em regra, efeitos *ex nunc*." (é *ex tunc*) | TCU 2025, item 115, **E** (P1) |
| T8 | idem | "Na burocracia, a mudança opera-se *de baixo para cima*." | TCU 2025, item 52, **E** (P1) |
| T8 | idem (comparativo invertido) | "A auditoria operacional tem *menor* flexibilidade de temas e métodos que a de conformidade." | CGE-RJ 2023, item 67, **E** (P2) |
| T9 | **Verdade parcial: oração concessiva falsa** | "*Embora não se aplique* à concessão de uso de bens públicos, a lei aplica-se à alienação de bens." (a 1.ª parte é falsa) | TCU 2025, item 82, **E** (P1) |
| T9 | idem (segunda oração absurda) | "Prazos da LAI contam do dia útil seguinte [ok], e a divulgação ocorre *unicamente* em meio impresso." | CGE-RJ 2023, item 97, **E** (P2) |
| T10 | **Nexo causal falso ("logo", "portanto")** | "Hibernate usa estratégia otimista; *logo*, nessa versão, prescinde-se da pessimista." | SERPRO 2023, item 77, **E** (P4) |
| T11 | **Mistura de dois institutos ou categorias** | "Controle de *legalidade* confronta a conduta com a norma, avaliando *conveniência e oportunidade*." (mistura com o mérito) | CGE-RJ 2023, item 114, **E** (P2) |
| T11 | idem | "Crimes imprescritíveis incluem racismo *e os hediondos*." (acrescenta um elemento intruso à lista correta) | CGE-RJ 2023, item 75, **E** (P2) |
| T12 | **Enumeração com intruso ou faltante** | "Papéis do Scrum: *scrum master*, *product owner* e *product backlog*." (artefato no lugar de papel) | SERPRO 2023, item 62, **E** (P4) |
| T12 | idem | "NIST CSF 2.0 organiza-se em *três* funções: identificar, proteger e detectar." (são seis) | BCB 2024 TI, item 71, **E** (P3) |
| T13 | **Classificação errada (natureza do órgão ou entidade)** | "Prerrogativas sancionatórias elevam os tribunais de contas a órgãos do Poder Judiciário." | TCU 2025, item 118, **E** (P1) |
| T14 (TI) | **Comando, flag ou sintaxe trocados** | "Para criar *branch* nova no Git, usa-se `git add -b nome`." (é `checkout -b` / `switch -c`) | SERPRO 2023, item 82, **E** (P4) |
| T14 (TI) | **Saída de código calculada errada** | Função Java recursiva soma `y + f(y−1)` até 1; o item afirma que imprime 6. (imprime 5) | BCB 2024 TI, item 94, **E** (P3) |
| T14 (TI) | **Artefato não corresponde ao que é afirmado** | Um YAML com `kind: Service` "criará um *deployment* com imagem NGINX." | BCB 2024 TI, item 96, **E** (P3) |
| T15 (TI) | **Troca de padrão ou componente parecido** | "*Facade* separa a construção de objeto complexo da sua representação." (é o Builder) | BCB 2024 TI, item 91, **E** (P3) |

### 3.1 Como o Cebraspe distribui C e E
- Gabaritos definitivos contados: TCU 2025 TEFC, itens 51–120: **30 C / 32 E / 8 anulados**.
  CGE-RJ 2023, itens 51–120: **37 C / 33 E**. **A distribuição fica perto de 50/50.** Não há
  viés exploitável, e o autor deve manter cerca de 45–55% de C em qualquer lote.
- **Sequências mistas**: há blocos com 4 E seguidos (TCU 2025, itens 99–102) e blocos todos C
  (CGE-RJ 2023, itens 91–94). O equilíbrio é global, não por bloco.

### 3.2 Como os itens Certos ficam não óbvios
1. **Parecem extrapolação, mas são texto da norma**: um C longo e detalhado, cheio de elementos,
   que o candidato desconfia que tem intruso ("a fiscalização abrange... podendo inclusive
   fiscalizar operações de natureza sigilosa", TCU 2025, item 117, C).
2. **Contêm uma palavra "perigosa" que é verdadeira**: "sempre", "obrigatoriamente", "deve"
   (BCB 2024, item 82, C).
3. **Têm estrutura de ressalva verdadeira**: "Nenhuma pena passará da pessoa do condenado,
   *podendo* a reparação do dano... estender-se aos sucessores até o limite do patrimônio
   transferido" (CGE-RJ 2023, item 74, C), que parece pegadinha de exceção mas é a regra
   constitucional completa.
4. **Exigem o enquadramento correto de um cenário**: "a apreciação do segundo recurso
   representa controle fundamentado no poder hierárquico" (TCU 2025, item 72, C).
5. **Exigem calcular ou rodar mentalmente**: o código Python com `len()` sobre string, lista e
   dict (BCB 2024, item 95, C) tem a mesma aparência de um item E.
6. **São curtos e "óbvios demais"**: o candidato desconfiado marca E (CGE-RJ 2023, item 100;
   TCU 2025, item 68). Inclua alguns.

---

## 4. Lições das anulações e alterações de gabarito

Fórmulas oficiais recorrentes (paráfrase próxima), com contagem nas 5 provas C/E:

| Motivo oficial (forma usual) | Onde |
|---|---|
| "O item possibilita mais de uma interpretação, o que prejudicou seu julgamento objetivo." | **O mais comum**: TCU 2025 (itens 53, 56), BCB 2024 (itens 55, 101), SERPRO 2023 (67, 91, 93), TCE-RS 2025 (≥10 itens) |
| "A redação do item está ambígua" / "A redação do item prejudicou seu julgamento objetivo." | TCU 2025 (itens 70, 94), TCE-RS 2025 (item 99) |
| "A cobrança do item extrapola o conteúdo programático previsto no edital." | TCU 2025 (itens 91, 92, 93: o bloco inteiro de resultado fiscal) |
| "A ausência de informações relevantes (na redação do item) prejudicou o julgamento objetivo." | TCU 2025 (CB, item 40), SERPRO 2023 (66, 89), TCE-RS 2025 (item 14 TI) |
| "O emprego da expressão '...' prejudicou o julgamento objetivo." | BCB 2024: "garante que não haja discrepâncias" (item 56, **absoluto num item C**), "descente de gradiente"; TCU 2025: termo "sanções" (item 119); SERPRO 2023: "*factories*" no lugar de "*factors*" (106, 107) |
| "Há erro no código apresentado" / "A quebra indevida de linha no código pode causar erro de sintaxe." | TCE-RS 2025 TI (22, 23); SERPRO 2023 (item 72) |
| "Há divergência na doutrina / de entendimento no que se refere ao assunto." | CGE-RJ 2023 (CG, item 30); TCE-RS 2025 (44, 46, 34) |
| "A afirmação feita no item contém imprecisão." | TCE-RS 2025 (vários) |
| "Erro de grafia / concordância prejudicou o julgamento." | BCB 2024 ("convolucional", item 61); TCU 2025 (CB, item 7, concordância); TCE-RS 2025 ("outros") |
| "Há erro na primeira premissa proposta no enunciado." | TCE-RS 2025 (CG, itens 27 e 28, raciocínio lógico) |
| **Alteração** (gabarito trocado) | TCU 2025, item 85 (E→C), item 113 (C→E: tribunal administrativo com decisão definitiva violaria a cláusula pétrea de acesso ao Judiciário); BCB 2024, item 118 (E→C) |

**Lições para o autor:**
1. **Taxa de anulação real: 5–15% dos itens específicos.** Exemplos: TCU 2025, 8 de 70; BCB 2024
   TI, 6 de 70; SERPRO 2023, 9 de 70; TCE-RS 2025 TI, 10 de 100. Nosso alvo deve ser ficar bem
   abaixo disso, porque cada ambiguidade é um item "anulável" que ensina errado.
2. **Absoluto num item Certo é risco de anulação** (caso do BCB 2024, item 56: "garante que não
   haja"). Se o item é C, a palavra forte precisa ser literalmente sustentada pela fonte.
3. **Não cobre além do edital.** A CGU 2026 terá conteúdo programático próprio: cada item deve
   mapear para um tópico do edital (o caso TCU 2025, itens 91–93, mostra que até um bloco inteiro
   cai).
4. **Termos técnicos exatos**: tradução, grafia e sigla erradas anulam o item. O nome do
   conceito tem de ser o canônico (*factors*, "gradiente descendente", "convolucional").
5. **Código precisa compilar ou rodar como está impresso**: quebras de linha, aspas tipográficas
   (“ ”) dentro de código Python e indentação inválida já anularam itens.
6. **Ponto doutrinariamente controverso**: ancore em lei, súmula ou tese do STF/STJ, ou atribua
   ao autor ("Segundo X, ..."). Se mesmo assim houver divergência, não use.
7. **Cenário com informação faltante** (o caso "ausência de informações relevantes"): o cenário
   deve conter **todos os fatos** necessários e nenhum fato que permita duas leituras.
8. **Item C pode virar E** quando o autor ignora uma vedação constitucional maior (TCU 2025,
   item 113). Sempre cheque cláusula pétrea, súmula vinculante e lei posterior.

---

## 5. Diferenças entre itens de direito/administração e itens de TI

| Aspecto | Direito / Administração / Controle | TI |
|---|---|---|
| Âncora | Lei, decreto, IN, CF, jurisprudência, manual (ex.: IN 5/2017; Lei 14.133/2021) | Norma técnica (ISO/IEC 27001/27002, NIST CSF 2.0, OWASP Top 10), versão de produto ("Hibernate 6.2", "Apache Kafka 3.4", "SQLite 3", "ITIL v4") |
| Cenário | Narrativa com personagens e entes indeterminados | Requisito de negócio de um órgão real ("a área de TIC do BCB precisa...") ou um bloco de **código, YAML ou diagrama** |
| Pegadinha típica | Troca de instituto, competência, prazo ou classificação | Troca de comando ou flag, padrão GoF trocado, componente trocado (kube-scheduler × HPA), protocolo trocado (HTTP/1 × HTTP/2), formato trocado (SOAP em "HTML"), saída de código errada |
| Precisão | Literalidade da norma; "em regra" × exceção | **Exatidão sintática e de versão**; o item precisa ser verdadeiro ou falso na versão citada |
| Convenção de capa | – | "Considere que todos os programas mencionados estão em configuração-padrão e que não há restrições de proteção, de funcionamento e de uso" (salvo indicação no item). **Adote essa premissa nos nossos itens de TI.** |
| Formatação | Itálico para latim e estrangeirismos | `fonte monoespaçada` para comandos, código, nomes de classes e arquivos (`standalone.xml`, `git add`, `ReactDOM.render()`) |
| Fórmulas de item | "No caso, ...", "Nessa situação hipotética, ..." | "Considere o seguinte código... Ao ser executado, esse código apresentará o seguinte resultado: ..."; "O código a seguir está sintaticamente correto e atende à necessidade do usuário." |

---

## 6. Múltipla escolha do Cebraspe (quando houver)

Observado em PC-PE 2023 (Delegado), P6:
- O cabeçalho do caderno diz para marcar, em cada questão, **a única opção correta**, de acordo
  com o respectivo comando.
- **5 alternativas (A–E)**, marcadas com letra em círculo. Há dois tipos de enunciado:
  (a) "No que diz respeito a X, assinale a opção correta." / "A respeito de X, assinale a opção
  correta." / "Em relação a X, assinale a opção correta."; (b) **enunciado-tronco incompleto**
  que cada alternativa completa ("A ADPF ..." → "(A) pode ser liminarmente indeferida pelo
  relator, se sua petição inicial for inepta.").
- **Cada alternativa é construída como um item C/E**, com as mesmas pegadinhas do §3: restrição
  ("cabível *apenas* quando..."), troca de instituto, negação de exceção. A única correta costuma
  ser uma regra textual da lei ou um conceito de doutrina citada.
- **O gabarito preliminar é publicado com justificativa para cada alternativa** (CORRETA ou
  INCORRETA), citando o artigo da lei ou a doutrina com edição e página. **Modelo direto para o
  nosso "feedback por alternativa".**
- Segundo a imprensa especializada, a regra "uma errada anula uma certa" **não se aplica à
  múltipla escolha** (https://blogs.correiobraziliense.com.br/papodeconcurseiro/so-o-cebraspe-aplica-o-temido-criterio-uma-errada-anula-uma-certa-em-concursos/).
- Nas 5 provas de controle e TI de 2023–2025 analisadas, **todas as objetivas foram C/E**. Para a
  CGU 2026 o mais provável é C/E, mas só o edital confirma.

---

## 7. Regra de pontuação e implicações de design

- A capa das provas C/E diz que marcar C significa julgar o item CERTO e marcar E, ERRADO. Diz
  também que a ausência de marcação ou a marcação dupla não é pontuada, ou seja, **não recebe
  pontuação negativa**. Isso implica que **marcar errado recebe pontuação negativa**. Nos editais
  do Cebraspe com C/E, o efeito prático é **nota = nº de acertos − nº de erros** ("uma errada anula
  uma certa"): +1 por acerto, −1 por erro, 0 em branco.
- A regra é **recomendada pelo Cebraspe e adotada a critério do órgão contratante** (Correio
  Braziliense, link acima). **Confirmar no edital CGU 2026** antes de codificar no simulado.

**Implicações para o NoFluxo:**
1. **Treinar a decisão de deixar em branco**: o simulado deve pontuar +1/−1/0 e mostrar o "saldo
   líquido". O feedback deve explicitar quando o chute teria custado ponto.
2. **Cada item precisa ter gabarito inequívoco.** Com penalidade, um item ambíguo pune quem sabe
   a matéria. Isso reforça as lições do §4.
3. **Itens de "certeza parcial"** são o centro do treino: itens em que o aluno conhece metade da
   proposição (T9 e T10) ensinam a só marcar quando as duas partes estão confirmadas.
4. **Balancear C e E perto de 50/50**, sem padrão posicional, para não premiar o "chute sempre E"
   em itens com absoluto (§2).
5. **Explicação obrigatória para C e para E**: em item E, apontar **o trecho exato** que o torna
   errado e a versão corrigida. Em item C, apontar a fonte literal e por que a palavra
   "suspeita" é verdadeira.

---

## 8. Checklist do autor (resumo operacional)

1. Bloco = [cenário opcional] + comando ("... julgue os itens a seguir.") + 2 a 5 itens numerados.
   Nada de "Assertiva:".
2. A norma vai no comando com "Lei n.º NNNN/AAAA". O item usa "a referida lei" ou "nesse caso".
3. Cenário: 50–120 palavras, fatos neutros, nomes genéricos, entes "determinados"; **sem rótulo
   jurídico** (o item cobra o rótulo).
4. Item: 20–55 palavras, uma proposição; se houver duas orações, as duas precisam ser julgáveis.
5. Item E: aplicar **um** erro limpo de T1–T15. Nunca dois erros sutis, nunca erro de português.
6. Item C: ao menos 1/3 deles com uma "isca" verdadeira (palavra forte, ressalva, item longo).
7. Absolutos e atenuadores nos dois gabaritos. Mirar 45–55% de C.
8. Toda palavra forte num item C precisa estar **literalmente** na fonte.
9. TI: versão explícita; premissa de configuração-padrão; código que roda como está impresso;
   aspas retas; sintaxe conferida.
10. Cada item mapeado a um tópico do edital; sem tema doutrinariamente controverso sem âncora.
11. Feedback: fonte (artigo, súmula ou norma), trecho que decide o gabarito e, se E, a versão
    correta.
