-- calendario_academico_eventos: eventos do calendário acadêmico da UnB por período
-- (matrícula, rematrícula, matrícula extraordinária, trancamentos, feriados, marcos...).
-- O backend (services/periodo_letivo.service.ts) lê daqui as janelas do ESTUDANTE e expõe
-- a `fase` em GET /planejamento/periodo-letivo e em `periodoLetivo` de gerar-plano.
--
-- APLICAR À MÃO (não é aplicada automaticamente): cole o arquivo inteiro no SQL Editor do
-- Supabase e rode. É idempotente (pode rodar de novo sem perder dados). Coberta por
-- backend/tests-ts/db/calendario-academico-eventos.pglite.test.ts.
--
-- QUEM ESCREVE:
--   * o loader do scraper (DBA/), com a chave service_role via PostgREST → fonte = 'scraper';
--   * você, à mão, no SQL Editor (role postgres, sem claim de JWT) → o trigger marca
--     fonte = 'manual' sozinho em qualquer INSERT ou em UPDATE que mude tipo, executor,
--     ordem, data_inicio, data_fim ou descricao.
--   REGRA: linha com fonte = 'manual' NUNCA é sobrescrita pelo scraper. O loader deve
--   pular essas linhas, e o trigger garante isso no banco: QUALQUER UPDATE vindo do
--   service_role (claim do JWT ou current_user) numa linha 'manual' é ignorado (a linha
--   fica como está, inclusive a fonte). Só roles fora do service_role (o dono no SQL
--   Editor) podem mudar a fonte — é a exceção usada para devolver a linha ao scraper.
--
-- COMO EDITAR (SQL Editor). Datas são timestamptz: informe o fuso (-03 = Brasília).
-- Evento de dia inteiro: início 00:00:00-03 e fim 23:59:59-03 do último dia.
--   UPDATE public.calendario_academico_eventos
--      SET data_inicio = '2027-02-24 00:00:00-03',
--          data_fim    = '2027-03-01 23:59:59-03'
--    WHERE periodo = '2027.1' AND tipo = 'matricula' AND executor = 'Estudante' AND ordem = 0;
--   -- conferir: SELECT periodo, tipo, executor, ordem, data_inicio, data_fim, fonte
--   --           FROM public.calendario_academico_eventos WHERE periodo = '2027.1' ORDER BY data_inicio;
-- Inserir um evento que o scraper não pegou:
--   INSERT INTO public.calendario_academico_eventos (periodo, tipo, executor, data_inicio, data_fim, descricao)
--   VALUES ('2027.1', 'rematricula', 'Estudante', '2027-03-05 00:00:00-03', '2027-03-08 23:59:59-03', 'Rematrícula');
-- Devolver uma linha ao scraper (desfazer a edição manual): mude SÓ a fonte, sem mexer nos
-- dados, e a próxima carga do scraper volta a atualizá-la:
--   UPDATE public.calendario_academico_eventos SET fonte = 'scraper' WHERE id = <id>;

BEGIN;

CREATE TABLE IF NOT EXISTS public.calendario_academico_eventos (
  id            bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  periodo       text NOT NULL CHECK (periodo ~ '^\d{4}\.[124]$'),
  tipo          text NOT NULL,
  executor      text NOT NULL DEFAULT '',
  ordem         smallint NOT NULL DEFAULT 0,
  data_inicio   timestamptz,
  data_fim      timestamptz,
  descricao     text,
  texto_bruto   text,
  fonte         text NOT NULL DEFAULT 'scraper' CHECK (fonte IN ('scraper', 'manual')),
  pdf_url       text,
  pdf_versao    date,
  atualizado_em timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT calendario_academico_eventos_chave UNIQUE (periodo, tipo, executor, ordem),
  CHECK (data_inicio IS NULL OR data_fim IS NULL OR data_fim >= data_inicio)
);

CREATE INDEX IF NOT EXISTS calendario_academico_eventos_periodo_idx
  ON public.calendario_academico_eventos (periodo);

-- RLS: leitura pública (calendário não tem dado pessoal); sem policy de escrita —
-- service_role (BYPASSRLS) e o dono no SQL Editor escrevem, anon/authenticated não.
ALTER TABLE public.calendario_academico_eventos ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS calendario_academico_eventos_leitura_publica ON public.calendario_academico_eventos;
CREATE POLICY calendario_academico_eventos_leitura_publica
  ON public.calendario_academico_eventos
  FOR SELECT TO anon, authenticated
  USING (true);

-- Grants explícitos (não depender dos default privileges do projeto).
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON TABLE public.calendario_academico_eventos FROM anon, authenticated;
GRANT SELECT ON TABLE public.calendario_academico_eventos TO anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON TABLE public.calendario_academico_eventos TO service_role;

-- Trigger: marca edição manual e protege a linha manual do loader.
-- É service_role (loader) quando a claim do JWT publicada pelo PostgREST diz isso
-- (formato antigo request.jwt.claim.role ou novo request.jwt.claims->>'role') OU quando
-- a sessão roda como a role service_role (current_user; ex.: SET ROLE, conexão direta).
-- No SQL Editor (role postgres, sem claim) não é service_role.
CREATE OR REPLACE FUNCTION public.calendario_academico_eventos_marcar_fonte()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
DECLARE
  v_role text := coalesce(
    nullif(current_setting('request.jwt.claim.role', true), ''),
    nullif((nullif(current_setting('request.jwt.claims', true), '')::json ->> 'role'), '')
  );
  v_service boolean := v_role IS NOT DISTINCT FROM 'service_role'
                       OR current_user = 'service_role';
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NOT v_service THEN
      NEW.fonte := 'manual';
    END IF;
  ELSIF v_service THEN
    IF OLD.fonte = 'manual' THEN
      -- o loader nunca mexe em linha manual, em NENHUM UPDATE (nem o upsert com os
      -- mesmos dados e fonte='scraper' tira o flag): a linha fica como está.
      RETURN OLD;
    END IF;
  ELSIF (NEW.tipo, NEW.executor, NEW.ordem, NEW.data_inicio, NEW.data_fim, NEW.descricao)
        IS DISTINCT FROM
        (OLD.tipo, OLD.executor, OLD.ordem, OLD.data_inicio, OLD.data_fim, OLD.descricao) THEN
    -- fora do service_role, mudar dado marca 'manual'. Mudar SÓ a fonte (sem dado) é
    -- permitido: é assim que o dono devolve a linha ao scraper (SET fonte = 'scraper').
    NEW.fonte := 'manual';
  END IF;
  NEW.atualizado_em := now();
  RETURN NEW;
END
$$;

DROP TRIGGER IF EXISTS calendario_academico_eventos_marcar_fonte ON public.calendario_academico_eventos;
CREATE TRIGGER calendario_academico_eventos_marcar_fonte
  BEFORE INSERT OR UPDATE ON public.calendario_academico_eventos
  FOR EACH ROW EXECUTE FUNCTION public.calendario_academico_eventos_marcar_fonte();

COMMENT ON TABLE public.calendario_academico_eventos IS
'Eventos do calendário acadêmico da UnB por período (AAAA.1/.2 regulares, AAAA.4 verão), extraídos do PDF oficial pelo scraper (DBA/) ou editados à mão. '
'fonte=''scraper'': gravado pelo loader (service_role). fonte=''manual'': inserido/editado fora do service_role (ex.: SQL Editor), marcado pelo trigger. '
'REGRA: linha fonte=''manual'' nunca é sobrescrita pelo scraper (o loader pula e o trigger ignora UPDATE do service_role nela). '
'Para devolver a linha ao scraper: UPDATE ... SET fonte = ''scraper'' sem alterar os dados. '
'O backend lê as janelas do Estudante (matricula, rematricula, matricula_extraordinaria) para a fase de GET /planejamento/periodo-letivo.';

COMMENT ON COLUMN public.calendario_academico_eventos.periodo IS
'Período a que o evento pertence: AAAA.1, AAAA.2 (regulares) ou AAAA.4 (verão).';

COMMENT ON COLUMN public.calendario_academico_eventos.tipo IS
'Vocabulário controlado (snake_case): matricula, matricula_coordenacao, processamento_matricula, resultado_matricula, '
'ajuste_vagas_pre_rematricula, rematricula, rematricula_coordenacao, processamento_rematricula, resultado_rematricula, '
'ajuste_vagas_pre_extraordinaria, matricula_extraordinaria, solicitacao_sei_flexibilizacao, retirada_disciplina, '
'trancamento_parcial, trancamento_geral, periodo_letivo, periodo_aulas, marco_25pct, marco_50pct, marco_75pct, '
'feriado, ponto_facultativo, mencao_final_consolidacao, desligamento_processamento, reintegracao (e outros que o PDF trouxer, '
'sempre em snake_case). O backend usa matricula, rematricula e matricula_extraordinaria.';

COMMENT ON COLUMN public.calendario_academico_eventos.executor IS
'Quem executa a etapa, como no PDF, com espaços em volta da barra removidos pelo scraper (ex.: ''Estudante'', ''Coordenação'', ''Estudante/Coordenação''); '''' quando não se aplica. '
'O backend usa ''Estudante'' (e ''Estudante/Coordenação'' na matricula_extraordinaria), comparando sem caixa/acento/espaço; '
'empate de executor e ordem (ex.: linha manual digitada como ''Estudante/ Coordenação'') → vence fonte=''manual''.';

COMMENT ON COLUMN public.calendario_academico_eventos.ordem IS
'Desempate dentro de (periodo, tipo, executor). Tipos de dia único (feriado, ponto_facultativo, marco_25pct/50pct/75pct): MMDD da data (02/04 → 402), estável em retificações do PDF. '
'Demais tipos: 0; havendo mais de uma janela, 0, 1, 2... pelo início; o backend usa a de menor ordem. '
'Ao inserir à mão um feriado/marco, use ordem = MMDD (senão o loader passa a pular o grupo inteiro, com aviso).';

COMMENT ON COLUMN public.calendario_academico_eventos.data_inicio IS
'Início do evento (timestamptz; dia inteiro = 00:00:00-03). Nulo = sem limite inicial.';

COMMENT ON COLUMN public.calendario_academico_eventos.data_fim IS
'Fim do evento, inclusivo (timestamptz; dia inteiro = 23:59:59-03 do último dia). Nulo = sem limite final.';

COMMENT ON COLUMN public.calendario_academico_eventos.texto_bruto IS
'Linha original do PDF, para auditoria do parser.';

COMMENT ON COLUMN public.calendario_academico_eventos.fonte IS
'''scraper'' (loader com service_role) ou ''manual'' (edição fora do service_role, marcada pelo trigger). Linha manual nunca é sobrescrita pelo scraper.';

COMMENT ON COLUMN public.calendario_academico_eventos.pdf_url IS 'URL do PDF do calendário de onde o evento foi extraído.';
COMMENT ON COLUMN public.calendario_academico_eventos.pdf_versao IS 'Data de versão/publicação do PDF de origem.';
COMMENT ON COLUMN public.calendario_academico_eventos.atualizado_em IS 'Última alteração da linha (renovado pelo trigger).';

COMMIT;
