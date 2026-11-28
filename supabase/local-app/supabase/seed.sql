-- Seed básico do Supabase local do app (supabase/local-app). Roda sozinho no `supabase start` e no `supabase db reset`.
--
-- Catálogo SINTÉTICO no formato da UnB: códigos e nomes parecidos com os reais, mas nada aqui é cópia do banco.
-- Usa só colunas que existem ANTES de 20261125_universidade_multi_tenant.sql: o schema local é o dump da produção, e a
-- migration da UFRN é aplicada depois, à mão, para ser testada (ver README.md). Linhas fictícias da UFRN ficam em
-- ../seed_ufrn_ficticio.sql, que só roda depois da migration.
--
-- Conteúdo: 2 cursos com 1 matriz cada, 12 matérias (obrigatórias e optativas), pré/co-requisitos, equivalências, turmas
-- em 2026.2 e 2027.1 (com um conflito de horário e uma turma lotada), calendário 2026.1-2027.1 e um usuário de teste:
--   e-mail aluno@nofluxo.local / senha nofluxo-local
-- Sem materias_vetorizadas: a busca do Darcy precisa de embeddings reais.

BEGIN;

-- ---------------------------------------------------------------------------
-- Cursos e matrizes (id_curso = código do currículo antes da barra, como o script 01 grava)
-- ---------------------------------------------------------------------------
INSERT INTO public.cursos (id_curso, nome_curso, tipo_curso, turno, campus) VALUES
  (6360, 'ENGENHARIA DE SOFTWARE', 'Bacharelado', 'DIURNO', 'FGA'),
  (1856, 'CIENCIA DA COMPUTACAO', 'Bacharelado', 'DIURNO', 'DARCY RIBEIRO');

INSERT INTO public.matrizes (id_curso, versao, ano_vigor, curriculo_completo, status,
                             ch_obrigatoria_exigida, ch_optativa_exigida, ch_complementar_exigida, ch_total_exigida) VALUES
  (6360, '2', '2024.1', '6360/2 - 2024.1', 'Ativa', 2400, 600, 200, 3200),
  (1856, '1', '2015.1', '1856/1 - 2015.1', 'Ativa', 2500, 600, 100, 3200);

-- ---------------------------------------------------------------------------
-- Matérias
-- ---------------------------------------------------------------------------
INSERT INTO public.materias (codigo_materia, nome_materia, carga_horaria, departamento, ementa)
SELECT v.codigo, v.nome, v.ch, v.depto, 'Ementa fictícia do seed local.'
FROM (VALUES
  ('MAT0025', 'CALCULO 1', 90, 'MAT'),
  ('MAT0026', 'CALCULO 2', 90, 'MAT'),
  ('CIC0004', 'ALGORITMOS E PROGRAMACAO DE COMPUTADORES', 90, 'CIC'),
  ('CIC0002', 'FUNDAMENTOS TEORICOS DA COMPUTACAO', 60, 'CIC'),
  ('CIC0090', 'ESTRUTURAS DE DADOS', 60, 'CIC'),
  ('CIC0093', 'INTELIGENCIA ARTIFICIAL', 60, 'CIC'),
  ('EST0023', 'PROBABILIDADE E ESTATISTICA', 60, 'EST'),
  ('FGA0158', 'ORIENTACAO A OBJETOS', 60, 'FGA'),
  ('FGA0030', 'ESTRUTURAS DE DADOS 1', 60, 'FGA'),
  ('FGA0124', 'PROJETO DE ALGORITMOS', 60, 'FGA'),
  ('FGA0003', 'COMPILADORES 1', 60, 'FGA'),
  ('FGA0242', 'TOPICOS ESPECIAIS EM SOFTWARE', 60, 'FGA')
) AS v(codigo, nome, ch, depto);

-- nivel 0 + tipo_natureza 1 = optativa (contrato do DBA/database/README.md)
INSERT INTO public.materias_por_curso (id_matriz, id_materia, nivel, tipo_natureza)
SELECT mt.id_matriz, m.id_materia, v.nivel, v.natureza
FROM (VALUES
  ('6360/2 - 2024.1', 'MAT0025', 1, 0), ('6360/2 - 2024.1', 'CIC0004', 1, 0),
  ('6360/2 - 2024.1', 'MAT0026', 2, 0), ('6360/2 - 2024.1', 'FGA0158', 2, 0),
  ('6360/2 - 2024.1', 'FGA0030', 2, 0), ('6360/2 - 2024.1', 'FGA0124', 3, 0),
  ('6360/2 - 2024.1', 'EST0023', 3, 0), ('6360/2 - 2024.1', 'FGA0003', 0, 1),
  ('6360/2 - 2024.1', 'FGA0242', 0, 1),
  ('1856/1 - 2015.1', 'MAT0025', 1, 0), ('1856/1 - 2015.1', 'CIC0004', 1, 0),
  ('1856/1 - 2015.1', 'CIC0002', 2, 0), ('1856/1 - 2015.1', 'MAT0026', 2, 0),
  ('1856/1 - 2015.1', 'CIC0090', 2, 0), ('1856/1 - 2015.1', 'EST0023', 3, 0),
  ('1856/1 - 2015.1', 'CIC0093', 0, 1), ('1856/1 - 2015.1', 'FGA0003', 0, 1)
) AS v(curriculo, codigo, nivel, natureza)
JOIN public.matrizes mt ON mt.curriculo_completo = v.curriculo
JOIN public.materias m ON m.codigo_materia = v.codigo;

-- ---------------------------------------------------------------------------
-- Requisitos e equivalências (expressao_logica: código único ou árvore E/OU, como o expressao_parser gera)
-- ---------------------------------------------------------------------------
INSERT INTO public.pre_requisitos (id_materia, expressao_original, expressao_logica)
SELECT m.id_materia, v.original, v.logica::jsonb
FROM (VALUES
  ('MAT0026', 'MAT0025', '"MAT0025"'),
  ('FGA0158', 'CIC0004', '"CIC0004"'),
  ('FGA0030', 'CIC0004', '"CIC0004"'),
  ('CIC0090', 'CIC0004', '"CIC0004"'),
  ('EST0023', 'MAT0026', '"MAT0026"'),
  ('FGA0124', '( FGA0030 E MAT0025 )', '{"operador": "E", "condicoes": ["FGA0030", "MAT0025"]}'),
  ('FGA0003', '( FGA0124 OU CIC0002 )', '{"operador": "OU", "condicoes": ["FGA0124", "CIC0002"]}'),
  ('CIC0093', '( CIC0090 OU FGA0030 )', '{"operador": "OU", "condicoes": ["CIC0090", "FGA0030"]}')
) AS v(codigo, original, logica)
JOIN public.materias m ON m.codigo_materia = v.codigo;

INSERT INTO public.co_requisitos (id_materia, expressao_original, expressao_logica)
SELECT m.id_materia, 'CIC0004', '"CIC0004"'::jsonb
FROM public.materias m WHERE m.codigo_materia = 'CIC0002';

-- Uma genérica (sem curso) e uma específica de currículo.
INSERT INTO public.equivalencias (id_materia, id_curso, curriculo, data_vigencia, expressao_original, expressao_logica)
SELECT m.id_materia, v.id_curso, v.curriculo, v.vigencia, v.original, v.logica::jsonb
FROM (VALUES
  ('CIC0090', NULL::bigint, NULL, NULL::date, 'FGA0030', '"FGA0030"'),
  ('FGA0030', 6360, '6360/2', DATE '2024-01-01', 'CIC0090', '"CIC0090"')
) AS v(codigo, id_curso, curriculo, vigencia, original, logica)
JOIN public.materias m ON m.codigo_materia = v.codigo;

-- ---------------------------------------------------------------------------
-- Turmas (horário no formato do SIGAA da UnB: dias 2-7, turno M/T/N, módulos)
-- MAT0026 T01 e FGA0158 T01 se chocam em 24M34; FGA0124 T01 está lotada em 2026.2.
-- ---------------------------------------------------------------------------
INSERT INTO public.turmas (id_materia, turma, docente, horario, local, ano_periodo,
                           vagas_ofertadas, vagas_ocupadas, vagas_sobrando)
SELECT m.id_materia, v.turma, v.docente, v.horario, v.local, p.periodo,
       v.ofertadas, v.ocupadas * p.ocupacao, v.ofertadas - v.ocupadas * p.ocupacao
FROM (VALUES
  ('MAT0025', '01', 'DOCENTE FICTICIO 1', '246M12', 'PAT AT-101', 60, 52),
  ('MAT0025', '02', 'DOCENTE FICTICIO 2', '246T23', 'PAT AT-102', 60, 31),
  ('MAT0026', '01', 'DOCENTE FICTICIO 1', '246M34', 'PAT AT-101', 60, 40),
  ('CIC0004', '01', 'DOCENTE FICTICIO 3', '246N12', 'PJC BT-011', 50, 45),
  ('CIC0004', '02', 'DOCENTE FICTICIO 4', '246M45', 'FGA I1', 50, 20),
  ('CIC0002', '01', 'DOCENTE FICTICIO 5', '35M34', 'PJC BT-012', 40, 18),
  ('CIC0090', '01', 'DOCENTE FICTICIO 3', '24T45', 'PJC BT-011', 40, 33),
  ('CIC0093', '01', 'DOCENTE FICTICIO 6', '24M12', 'PJC BT-013', 40, 12),
  ('EST0023', '01', 'DOCENTE FICTICIO 7', '35T23', 'PAT AT-103', 60, 44),
  ('FGA0158', '01', 'DOCENTE FICTICIO 8', '24M34', 'FGA I2', 45, 30),
  ('FGA0030', '01', 'DOCENTE FICTICIO 9', '35M12', 'FGA I3', 45, 41),
  ('FGA0124', '01', 'DOCENTE FICTICIO 9', '35T45', 'FGA I3', 40, 40),
  ('FGA0003', '01', 'DOCENTE FICTICIO 10', '24N12', 'FGA I4', 30, 9),
  ('FGA0242', '01', 'DOCENTE FICTICIO 8', '35N12', 'FGA I2', 30, 15)
) AS v(codigo, turma, docente, horario, local, ofertadas, ocupadas)
JOIN public.materias m ON m.codigo_materia = v.codigo
-- 2026.2 com a ocupação acima; 2027.1 ainda sem matriculados.
CROSS JOIN (VALUES ('2026.2', 1), ('2027.1', 0)) AS p(periodo, ocupacao);

-- ---------------------------------------------------------------------------
-- Calendário (limite_matricula_25pct é coluna gerada: não entra no INSERT)
-- ---------------------------------------------------------------------------
INSERT INTO public.calendario_academico (periodo, ano, data_inicio, data_fim, texto_bruto) VALUES
  ('2026.1', 2026, DATE '2026-03-16', DATE '2026-07-18', 'Seed local: datas fictícias'),
  ('2026.2', 2026, DATE '2026-08-17', DATE '2026-12-19', 'Seed local: datas fictícias'),
  ('2027.1', 2027, DATE '2027-03-15', DATE '2027-07-17', 'Seed local: datas fictícias');

-- ---------------------------------------------------------------------------
-- Usuário de teste (Auth local + public.users, que o cadastro do frontend criaria)
-- ---------------------------------------------------------------------------
INSERT INTO auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                        confirmation_token, recovery_token, email_change, email_change_token_new)
VALUES ('00000000-0000-0000-0000-000000000000', '00000000-0000-4000-8000-000000000001',
        'authenticated', 'authenticated', 'aluno@nofluxo.local',
        extensions.crypt('nofluxo-local', extensions.gen_salt('bf')), now(),
        '{"provider": "email", "providers": ["email"]}', '{"name": "Aluno Local"}', now(), now(),
        '', '', '', '');

INSERT INTO auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
VALUES ('00000000-0000-4000-8000-000000000001', '00000000-0000-4000-8000-000000000001',
        '00000000-0000-4000-8000-000000000001', 'email',
        '{"sub": "00000000-0000-4000-8000-000000000001", "email": "aluno@nofluxo.local", "email_verified": true}',
        now(), now(), now());

INSERT INTO public.users (email, nome_completo, auth_id)
VALUES ('aluno@nofluxo.local', 'Aluno Local', '00000000-0000-4000-8000-000000000001');

COMMIT;
