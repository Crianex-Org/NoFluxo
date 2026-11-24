---
name: testes-acompanham-codigo
description: Verifica se todo código de produção alterado (backend, frontend, DBA, mcp_agent) teve seus testes alterados ou criados na mesma mudança. Use antes de commit/PR, ao revisar um diff, ou quando o usuário perguntar se os testes acompanharam o código.
---

# Testes acompanham o código

Regra do time: **mudou código de produção, mudou (ou criou) o teste na mesma entrega.**
A skill roda um script que compara o diff com `origin/main` e aponta o que ficou sem teste.

## Passo a passo

1. Rode a verificação a partir de qualquer pasta do repositório:

   ```bash
   bash .claude/skills/testes-acompanham-codigo/check.sh              # working tree + branch vs origin/main
   bash .claude/skills/testes-acompanham-codigo/check.sh origin/main minha-branch   # branch específica
   ```

2. Interprete cada linha:

   | Status | Significado | Ação |
   |---|---|---|
   | `OK` | algum teste que cita o módulo foi alterado/criado | conferir que ele realmente exercita a mudança |
   | `SEM-TESTE-ALTERADO` | já existem testes do módulo, mas nenhum foi tocado | atualizar/adicionar teste para o comportamento novo ou corrigido |
   | `SEM-TESTE-EXISTENTE` | nenhum teste referencia o módulo | criar teste novo |

3. Para cada pendência, **escreva o teste**, não apenas mexa num arquivo de teste qualquer:
   - bug corrigido → teste que falha antes da correção e passa depois;
   - função/branch novo → teste para cada decisão nova (caso verdadeiro e falso) e para os valores-limite;
   - regra de negócio → teste do comportamento esperado, não só "não lança erro".

4. Rode os testes da área e confirme que passam:

   ```bash
   cd backend  && npx jest tests-ts/<arquivo>.test.ts       # Jest
   cd frontend && npm run test:unit                          # Vitest
   cd DBA/tests && python -m pytest                          # Pytest (DBA); mcp_agent: test_*.py na pasta
   ```

5. Rode o script de novo: o resultado esperado é `Resultado: tudo certo`.

## Exceções (declare, não esconda)

Pode ficar sem teste novo apenas se a mudança for **sem efeito de comportamento**:
renomear variável, comentário, formatação, mover código sem alterar lógica já coberta.
Nesses casos, diga explicitamente no PR: "sem teste novo porque <motivo>" e confirme que os testes
existentes do módulo continuam passando. O script **não** reconhece exceções: ele vai listar o arquivo
e a justificativa vai na descrição do PR.

## Check no GitHub (PR)

O workflow `.github/workflows/testes-acompanham-codigo.yml` roda o mesmo script em todo PR e
fica vermelho se houver código sem teste alterado. Ele cobre "os testes existem e foram tocados";
"os testes passam" é o job de testes do workflow `CI` (`pipelineCI.yml`), então um PR só está
confiável com **os dois checks verdes**.

Saída para exceção legítima: aplique a label `sem-teste-necessario` no PR e explique o motivo na descrição.
Sem a label, o check bloqueia. Para exigir os checks antes do merge, marque ambos como "required" em
Settings → Branches → regra da `main` (isso é configuração do repositório, não do código).

## O que o script ignora

Tipos (`*.d.ts`, `types/`, `interfaces.ts`), `config/`, migrations, documentação, lockfiles e os próprios arquivos de teste.

## Limites (leia antes de confiar)

- A checagem é por **nome do módulo citado no teste**, não por cobertura: um teste que só importa o arquivo
  conta como `OK`. Sempre confira a qualidade do teste (use `npx jest --coverage` para ver branches).
- Não substitui revisão de código nem o CI; é um aviso rápido antes do PR.
- Esta skill não faz commit nem push.
