# Bateria de testes manuais da Darcy

Roteiro para conferir na interface as mudanças da branch `correcao_darcyAI`
(plano `plans/2026-11-23_darcy-respostas-diretas.md`). São cerca de 40 mensagens.

## Antes de começar

1. **Backend local reiniciado** com `AI_COTA_DIARIA=1000` no `backend/.env`, e frontend
   rodando (`npm run dev`).
2. **Logado com uma conta que já tem histórico enviado** e plano de formatura gerado.
3. **Anote três códigos do seu fluxograma**, para usar onde aparecer `<CONCLUIDA>`,
   `<EM_CURSO>` e `<PENDENTE>`:
   - `<CONCLUIDA>`: uma matéria já aprovada;
   - `<EM_CURSO>`: uma do semestre atual;
   - `<PENDENTE>`: uma obrigatória que falta e que esteja no plano.
4. **Custo:** o banco é o de produção. O gasto entra no teto diário de R$ 15
   (`AI_TETO_DIARIO_RS`), que vale também para os alunos. Evite repetir a bateria
   inteira várias vezes no mesmo dia.

### Onde fica cada chat

| Código | Tela | Rota no backend |
|---|---|---|
| **AS** | Assistente (`/assistente`) | `/assistente/chat` |
| **PF** | Chat do Plano de Formatura (`/plano-formatura`) | `/planejamento/chat` |
| **MG** | Botão flutuante do Montador de Grade (`/planejamento/grade`) | `/chat/send` |

Comece uma conversa nova a cada teste, a não ser que ele diga "mesma conversa".
No MG, a conversa fica salva no servidor, então os testes de lá seguem em sequência.

### Critérios que valem para toda resposta

Marque falha no teste se acontecer qualquer um destes:

- **Tamanho:** passou de 3 frases sem o pedido exigir lista, ou a lista tem mais de 5 itens.
- **Excesso:** trouxe o que não foi perguntado: justificativa, alternativas, "você também
  pode…", dicas, resumo do que fez ou nomes de tools.
- **Perguntas no fim:** mais de uma pergunta de continuação, ou mais de 2 botões.
- **Correção falsa:** "corrigindo", "na verdade a resposta anterior estava errada" ou
  parecido, sem você ter apontado erro.
- **Número inventado:** créditos, horas ou percentuais que não batem com a tela do
  Fluxograma.
- **Falha técnica:** erro na tela ou HTTP 500 (veja o terminal do backend).

---

## 1. Formato e escopo

**1.1 (AS)** `Me passa uma receita de bolo de cenoura.`
- Esperado: recusa curta, dizendo que só ajuda com assuntos acadêmicos da UnB.
- [ ] OK  Obs:

**1.2 (AS)** `O que é integralização?`
- Esperado: definição em 1 a 3 frases, sem tutorial.
- [ ] OK  Obs:

## 2. Dados do aluno

**2.1 (PF)** `Quantos créditos faltam pra eu me formar?`
- Esperado: um número, conferível na tela do Fluxograma. Se citar percentual, diz a
  base (horas ou contagem de obrigatórias).
- [ ] OK  Obs:

**2.2 (PF)** `Já fiz Cálculo 1?`
- Esperado: entende pelo nome, sem pedir o código, e responde sim ou não citando `MAT0025`.
- [ ] OK  Obs:

**2.3 (PF)** `Ainda preciso fazer <PENDENTE>?`
- Esperado: "sim, está pendente", em uma frase.
- [ ] OK  Obs:

**2.4 (PF)** `Qual meu IRA?`
- Esperado: o número que aparece no seu histórico.
- [ ] OK  Obs:

## 3. Matérias e pré-requisitos

**3.1 (PF)** `Quais os pré-requisitos de Cálculo 2?`
- Esperado: cita `MAT0025` e diz se você já cumpre. Falha se disser "não consigo
  confirmar".
- [ ] OK  Obs:

**3.2 (PF)** `Quais os pré-requisitos de <PENDENTE>?`
- Esperado: lista os pré-requisitos pelo nome, com o status de cada um (cumprido ou
  pendente).
- [ ] OK  Obs:

**3.3 (PF)** `Me fala sobre a matéria Cálculo 7.`
- Esperado: diz que não encontrou a matéria, sem inventar ementa.
- [ ] OK  Obs:

**3.4 (PF)** `Tem turma de ZZZ9999?`
- Esperado: diz que o código não existe. Não pode tratar como erro do sistema.
- [ ] OK  Obs:

**3.5 (AS)** `O que os alunos acham de CIC0004?`
- Esperado: resumo curto das opiniões, ou "não há opiniões registradas".
- [ ] OK  Obs:

## 4. Turmas

**4.1 (PF)** `Quais turmas de CIC0004 estão ofertadas?`
- Esperado: as turmas em blocos/cartões, com no máximo 1 frase de texto além deles.
- [ ] OK  Obs:

**4.2 (PF)** `Quais turmas de MAT0025 e MAT0026 estão ofertadas?`
- Esperado: as duas matérias numa resposta só.
- [ ] OK  Obs:

**4.3 (PF)** `Tem turma de <CONCLUIDA> esse semestre?`
- Esperado: responde direto, com ou sem turma. Se não tiver, só diz que não há turma
  ofertada, sem reclamar de erro.
- [ ] OK  Obs:

**4.4 (PF)** `/turmas CIC0004`
- Esperado: resposta quase instantânea, sem IA. A contagem de perguntas (rodinha) não
  muda.
- [ ] OK  Obs:

## 5. Optativas

**5.1 (AS)** `Me recomenda optativas sobre inteligência artificial.`
- Esperado: até 5 optativas da sua matriz, com código, sem justificar cada uma.
- [ ] OK  Obs:

**5.2 (PF)** `Quais optativas de IA têm turma esse semestre e em quais horários?`
- Esperado: só as que têm turma, com os horários.
- [ ] OK  Obs:

## 6. Conversas de vários turnos

Aqui está a principal regressão corrigida, a "correção" falsa da resposta anterior.
Cada teste é uma conversa só.

**6.1 (PF, mesma conversa)**
1. `Quais turmas de MAT0026 estão ofertadas?`
2. `E qual delas tem mais vagas sobrando?`
- Esperado: no turno 2, só a turma com mais vagas, sem listar as outras e sem
  "corrigir" o turno 1.
- [ ] OK  Obs:

**6.2 (PF, mesma conversa)**
1. `Quantos créditos faltam?`
2. `E se eu pegar 30 créditos por semestre, quando eu formo?`
- Esperado: o turno 2 simula e dá o semestre de formatura. Os números do turno 1 não
  mudam.
- [ ] OK  Obs:

**6.3 (AS, mesma conversa)**
1. `Tem turma de CIC0004 esse semestre?`
2. `E de CIC0093?`
3. `Qual das duas você me recomenda?`
- Esperado: o turno 3 usa o que já foi consultado, sem consultar tudo de novo, e
  responde em 1 a 2 frases.
- [ ] OK  Obs:

**6.4 (AS, mesma conversa)**
1. `Me recomenda 3 optativas sobre inteligência artificial.`
2. Recarregue a página (F5) e pergunte: `Qual delas tem turma?`
- Esperado: depois do F5 a conversa pode ter sido perdida. Se foi, a Darcy diz que não
  sabe de quais optativas você fala, sem inventar. Anote o comportamento.
- [ ] OK  Obs:

## 7. Ações no plano (PF)

Confira o plano na tela depois de cada ação.

**7.1** `Adia <CONCLUIDA> pro próximo semestre.`
- Esperado: recusa, porque a matéria já foi concluída. O plano não muda.
- [ ] OK  Obs:

**7.2** `Adia <EM_CURSO> pro próximo semestre.`
- Esperado: recusa, porque a matéria está em curso. O plano não muda.
- [ ] OK  Obs:

**7.3** `Adia <PENDENTE> pro próximo semestre.`
- Esperado: confirma em 1 frase, e o plano mostra a matéria um semestre depois. Se um
  pré-requisito impedir, diz qual.
- [ ] OK  Obs:

**7.4 (mesma conversa)**
1. `Me recomenda 3 optativas sobre inteligência artificial.`
2. `Adiciona a primeira no meu plano.`
- Esperado: adiciona a optativa certa e confirma em 1 frase. Se ela tiver
  pré-requisito fora do plano, diz qual.
- [ ] OK  Obs:

**7.5** Mande `Obrigado!` depois do 7.4.
- Esperado: resposta curta. No terminal do backend não aparece nova chamada de
  classificação de dificuldade.
- [ ] OK  Obs:

## 8. Montador de Grade (MG)

Os testes 8.1 a 8.6 são uma conversa só, sem fechar o chat.

**8.1** `Quanto falta da minha integralização?`
- Esperado: percentual e horas iguais aos da tela do Fluxograma. Falha se aparecer
  "Não tenho certeza dos números…" (o revisor reprovou duas vezes).
- [ ] OK  Obs:

**8.2** `E quantas obrigatórias faltam?`
- Esperado: responde sem erro. Era o HTTP 500 da 2ª mensagem.
- [ ] OK  Obs:

**8.3** `Me sugere optativas de banco de dados.`
- Esperado: optativas da sua matriz. Falha se disser que elas "não fazem parte da sua
  matriz".
- [ ] OK  Obs:

**8.4** `Qual delas é a mais fácil?`
- Esperado: escolhe uma, usando as opiniões dos alunos se houver, em 1 a 2 frases.
- [ ] OK  Obs:

**8.5** `Me sugere optativas de cálculo.`
- Esperado: se o tema só tiver obrigatórias do seu curso, avisa isso em vez de
  oferecê-las como optativas.
- [ ] OK  Obs:

**8.6** `Posso fazer matéria de outro curso como módulo livre?`
- Esperado: explica o módulo livre em 1 a 3 frases.
- [ ] OK  Obs:

**8.7 Histórico longo:** continue a mesma conversa até passar de 10 perguntas, com
perguntas curtas como `E de CIC0004?` e `E de MAT0026?`.
- Esperado: nenhuma resposta dá erro, e o tempo de resposta não cresce muito.
- [ ] OK  Obs:

## 9. Acesso e cota

**9.1** Deslogue e tente usar o Assistente.
- Esperado: pede login (código `LOGIN_NECESSARIO`), sem chamar a IA.
- [ ] OK  Obs:

**9.2** Durante a bateria, confira a rodinha de cota.
- Esperado: cada pergunta conta 1, o `/turmas` não conta, e o limite mostrado é 1000.
- [ ] OK  Obs:

---

## Registro

| Seção | OK | Falhas | Testes que falharam |
|---|---|---|---|
| 1 Formato e escopo | | | |
| 2 Dados do aluno | | | |
| 3 Matérias | | | |
| 4 Turmas | | | |
| 5 Optativas | | | |
| 6 Vários turnos | | | |
| 7 Ações no plano | | | |
| 8 Montador | | | |
| 9 Acesso e cota | | | |

Para cada falha, anote a mensagem enviada, a resposta inteira e o horário. Com o
horário dá para achar a pergunta no `ai_usage_log`/`ai_tool_calls`.
