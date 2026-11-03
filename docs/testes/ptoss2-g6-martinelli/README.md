# Relatório PTOSS-2 — Grupo 6: Martinelli

Relatório de Testes Unitários (FGA0314 — Testes de Software, 2026.2) em LaTeX.
Substitui o documento do SharePoint: o conteúdo foi convertido da versão de 02/11/2026.

## Como cada um trabalha

Cada integrante edita **só o próprio arquivo** em `secoes/` e põe as imagens em
`figuras/<nome>/`, na sua branch. Assim os PRs não conflitam entre si.

| Arquivo | Quem |
|---|---|
| `secoes/05-1-guilherme-horario-slots.tex` | Guilherme |
| `secoes/05-2-marcos-montador-prioritarias.tex` | Marcos |
| `secoes/05-3-leonardo-optativas.tex` | Leonardo |
| `secoes/05-4-pedro-grade-estado.tex` | Pedro |
| `secoes/05-5-heitor-chat-memoria.tex` | Heitor |
| `secoes/05-6-felipe-grade-acao.tex` | Felipe |
| `secoes/06-tdd-leonardo-sanitizar-termos.tex` | Leonardo (TDD) |
| `secoes/10-apendice-felipe-horario-slots.tex` | Felipe (relatório individual de `horario_slots.ts`, apêndice) |
| `secoes/00-capa.tex`, `01` a `04`, `07` a `09` | partes comuns — combinar no grupo antes de editar |

`relatorio.tex` só monta o documento (`\input` de cada seção) e define os comandos abaixo;
mexa nele só para incluir uma seção nova.

## Comandos disponíveis

- `\figura{figuras/<nome>/arquivo.png}` — imagem na largura da página.
- `\figuralegenda{figuras/<nome>/arquivo.png}{Legenda}` — imagem com legenda.
- `\code{texto}` — trecho de código no texto (escape `_`, `&`, `%`, `#`, `{`, `}` com `\`).
- `\pendente` — marca uma parte ainda não preenchida (aparece como *[a preencher]*).
- `\begin{tabelaverdade}{D1: C1 \&\& C2}{C1 & C2 & D1} ... \end{tabelaverdade}` — tabela-verdade
  MC/DC com as colunas `#`, condições, decisão, Entrada e Teste.
- Tabelas: `longtable` com colunas `P{0.3\linewidth}` (alinhadas à esquerda).

As instruções do modelo da disciplina ficaram como comentários `% Template: ...` em cada seção.

## Compilar

```bash
cd docs/testes/ptoss2-g6-martinelli
latexmk -pdf relatorio.tex
```

Também compila no Overleaf (envie a pasta inteira; compilador pdfLaTeX). O PDF e os arquivos
auxiliares ficam fora do Git (`.gitignore` desta pasta).

Se o pacote de português do babel não estiver instalado, o documento cai para o inglês
(só muda a hifenização); no Overleaf e no TeX Live completo ele usa o português.
