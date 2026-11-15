-- Custo da IA na Claude (Anthropic): preços, moeda em dólar e saldo (13/11/2026).
-- Aplicar manualmente no SQL Editor do Supabase DEPOIS de 20260930_ai_saldo.sql
-- e JUNTO do deploy do backend que chama a Claude (o saldo começa a descontar
-- a partir do instante em que esta migration roda).
-- Idempotente: pode ser reaplicada (não duplica o saldo nem converte duas vezes).
--
-- Por quê: os créditos da Maritaca acabaram e o planejador e a classificação de
-- dificuldade passaram a usar a Claude, cobrada em dólar. O dashboard calcula
-- custo = tokens × ai_pricing e lê a moeda de max(ai_pricing.currency), sem
-- conversão — então a tabela inteira precisa estar numa moeda só.
--
-- O que faz (só dados; nenhuma função ou tabela muda):
--   1. ai_pricing dos modelos da Claude, em USD. A coluna é por 1 mil tokens;
--      o preço público é por 1 milhão (÷ 1000):
--        modelo             entrada US$/1M   saída US$/1M   uso no NoFluxo
--        claude-haiku-5-5        0,10            0,50       agente e classificação (padrão)
--        claude-sonnet-5-5       2,00           10,00       reserva (CLAUDE_MODEL_AGENTE)
--        claude-opus-5-5         4,00           20,00       reserva (CLAUDE_MODEL_AGENTE)
--      Fonte: https://platform.claude.com/docs/en/about-claude/pricing (11/2026).
--      Haiku 5.5: US$ 0,50 / 2,50 por 1M quando o prompt passa de 100 mil tokens
--      (não é o caso aqui: a média é ~5 mil tokens por chamada). Os tokens de
--      raciocínio do modelo já vêm contados na saída.
--   2. Linhas antigas em BRL (sabia-4, sabiazinho-4, gemini-embedding-001)
--      convertidas para USD pela PTAX de venda de 12/11/2026 (R$ 5,6143), para
--      o histórico não inflar ~5,6× quando a moeda do dashboard virar USD.
--   3. ai_saldo_config: o saldo passa a descontar os modelos da Claude (a
--      coluna continua se chamando modelos_maritaca) e os limiares de alerta,
--      agora em dólar, ficam em US$ 10 (urgente) e US$ 25 (atenção).
--   4. Saldo inicial de US$ 100 (crédito promocional liberado para a API).
--
-- REVERSÃO (rodar numa transação):
--   DELETE FROM public.ai_saldo_registros WHERE observacao = 'Crédito promocional da API da Claude (limite liberado)';
--   DELETE FROM public.ai_pricing WHERE model LIKE 'claude-%';
--   UPDATE public.ai_pricing SET input_per_1k = round(input_per_1k * 5.6143, 8),
--          output_per_1k = round(output_per_1k * 5.6143, 8), currency = 'BRL' WHERE currency = 'USD';
--   UPDATE public.ai_saldo_config SET urgente_reais = 10, atencao_reais = 30,
--          modelos_maritaca = ARRAY['sabia-4', 'sabiazinho-4', 'sabia-3', 'sabia-3.1', 'sabiazinho-3'] WHERE id;

BEGIN;

-- 2. Histórico em BRL → USD (antes do upsert, para só tocar as linhas antigas).
UPDATE public.ai_pricing
   SET input_per_1k  = round(input_per_1k / 5.6143, 8),
       output_per_1k = round(output_per_1k / 5.6143, 8),
       currency      = 'USD',
       updated_at    = now()
 WHERE currency = 'BRL';

-- 1. Preços da Claude (USD por 1 mil tokens = preço por milhão ÷ 1000).
INSERT INTO public.ai_pricing (model, input_per_1k, output_per_1k, currency, updated_at) VALUES
  ('claude-sonnet-5-5', 0.002,  0.010,  'USD', now()),
  ('claude-haiku-5-5',  0.0001, 0.0005, 'USD', now()),
  ('claude-opus-5-5',   0.004,  0.020,  'USD', now())
ON CONFLICT (model) DO UPDATE
  SET input_per_1k  = EXCLUDED.input_per_1k,
      output_per_1k = EXCLUDED.output_per_1k,
      currency      = EXCLUDED.currency,
      updated_at    = EXCLUDED.updated_at;

-- 3. Modelos descontados do saldo e limiares em dólar.
UPDATE public.ai_saldo_config
   SET modelos_maritaca = ARRAY['claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-opus-5-5'],
       urgente_reais    = 10,
       atencao_reais    = 25,
       atualizado_em    = now()
 WHERE id;

-- 4. Saldo inicial: US$ 100 de crédito promocional.
INSERT INTO public.ai_saldo_registros (tipo, valor, observacao)
SELECT 'saldo_atual', 100, 'Crédito promocional da API da Claude (limite liberado)'
 WHERE NOT EXISTS (
   SELECT 1 FROM public.ai_saldo_registros
    WHERE observacao = 'Crédito promocional da API da Claude (limite liberado)');

COMMIT;
