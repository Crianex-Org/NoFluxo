-- Linhas FICTÍCIAS da UFRN para o Supabase local (supabase/local-app). Nada aqui vem da API nem dos dados abertos.
--
-- Rodar só depois de aplicar supabase/migrations/20261125_universidade_multi_tenant.sql e 20261125b_contas_sigaa.sql:
--   ./supabase/local-app/sql.sh supabase/local-app/seed_ufrn_ficticio.sql
-- `supabase db reset --workdir supabase/local-app` volta ao estado de produção (sem migration e sem estas linhas).
--
-- Serve para o aceite da F1 (rodar os scripts da UnB e conferir que nenhuma linha da UFRN muda) e para ver a UFRN no
-- app. Cobre: id_curso gerado pela IDENTITY (>= 1.000.000.000), id_externo, código com ponto (DIM0541.1) e horário M5/M6.
--
-- Limites enquanto as unicidades globais existirem (elas só caem na migration seguinte à 20261125):
--   * códigos de matéria e curriculo_completo não podem repetir os da UnB;
--   * calendario_academico fica sem linha da UFRN, porque o período ('2026.2') já é da UnB.
--
-- Usuário de teste: aluno.ufrn@nofluxo.local / senha nofluxo-local

BEGIN;

DO $$
BEGIN
  IF to_regtype('public.universidade') IS NULL THEN
    RAISE EXCEPTION 'Aplique antes supabase/migrations/20261125_universidade_multi_tenant.sql';
  END IF;
END
$$;

-- id_curso sai da IDENTITY criada pela migration; o id da fonte fica em id_externo.
INSERT INTO public.cursos (nome_curso, tipo_curso, turno, campus, universidade, id_externo) VALUES
  ('CIENCIA E TECNOLOGIA', 'Bacharelado', 'MT', 'NATAL', 'ufrn', 'ficticio-curso-1'),
  ('ENGENHARIA DE COMPUTACAO', 'Bacharelado', 'MT', 'NATAL', 'ufrn', 'ficticio-curso-2');

INSERT INTO public.matrizes (id_curso, versao, ano_vigor, curriculo_completo, status, universidade, id_externo,
                             ch_obrigatoria_exigida, ch_optativa_exigida, ch_complementar_exigida, ch_total_exigida)
SELECT c.id_curso, v.versao, v.ano_vigor, v.curriculo, 'Ativa', 'ufrn', v.id_externo, v.ch_obr, v.ch_opt, v.ch_comp, v.ch_total
FROM (VALUES
  ('ficticio-curso-1', '01', '2019.1', 'UFRN CT 01 - 2019.1', 'ficticio-matriz-1', 2160, 240, 0, 2400),
  ('ficticio-curso-2', '02', '2023.1', 'UFRN EC 02 - 2023.1', 'ficticio-matriz-2', 3300, 300, 120, 3720)
) AS v(curso_externo, versao, ano_vigor, curriculo, id_externo, ch_obr, ch_opt, ch_comp, ch_total)
JOIN public.cursos c ON c.universidade = 'ufrn' AND c.id_externo = v.curso_externo;

INSERT INTO public.materias (codigo_materia, nome_materia, carga_horaria, departamento, ementa, universidade, id_externo)
SELECT v.codigo, v.nome, v.ch, v.depto, 'Ementa fictícia do seed local da UFRN.', 'ufrn', v.id_externo
FROM (VALUES
  ('ECT2101', 'CALCULO I (FICTICIA)', 90, 'ECT', 'ficticio-comp-1'),
  ('ECT2102', 'CALCULO II (FICTICIA)', 90, 'ECT', 'ficticio-comp-2'),
  ('ECT2303', 'LINGUAGEM DE PROGRAMACAO (FICTICIA)', 60, 'ECT', 'ficticio-comp-3'),
  ('DIM0541.1', 'ESTRUTURAS DE DADOS BASICAS I (FICTICIA)', 60, 'DIMAP', 'ficticio-comp-4'),
  ('DIM0542', 'ESTRUTURAS DE DADOS BASICAS II (FICTICIA)', 60, 'DIMAP', 'ficticio-comp-5'),
  ('IMD0030', 'TOPICOS EM COMPUTACAO (FICTICIA)', 60, 'IMD', 'ficticio-comp-6')
) AS v(codigo, nome, ch, depto, id_externo);

INSERT INTO public.materias_por_curso (id_matriz, id_materia, nivel, tipo_natureza)
SELECT mt.id_matriz, m.id_materia, v.nivel, v.natureza
FROM (VALUES
  ('ficticio-matriz-1', 'ECT2101', 1, 0), ('ficticio-matriz-1', 'ECT2303', 1, 0),
  ('ficticio-matriz-1', 'ECT2102', 2, 0), ('ficticio-matriz-1', 'IMD0030', 0, 1),
  ('ficticio-matriz-2', 'ECT2101', 1, 0), ('ficticio-matriz-2', 'ECT2303', 1, 0),
  ('ficticio-matriz-2', 'ECT2102', 2, 0), ('ficticio-matriz-2', 'DIM0541.1', 2, 0),
  ('ficticio-matriz-2', 'DIM0542', 3, 0), ('ficticio-matriz-2', 'IMD0030', 0, 1)
) AS v(matriz_externa, codigo, nivel, natureza)
JOIN public.matrizes mt ON mt.universidade = 'ufrn' AND mt.id_externo = v.matriz_externa
JOIN public.materias m ON m.universidade = 'ufrn' AND m.codigo_materia = v.codigo;

INSERT INTO public.pre_requisitos (id_materia, expressao_original, expressao_logica)
SELECT m.id_materia, v.original, v.logica::jsonb
FROM (VALUES
  ('ECT2102', 'ECT2101', '"ECT2101"'),
  ('DIM0541.1', 'ECT2303', '"ECT2303"'),
  ('DIM0542', 'DIM0541.1', '"DIM0541.1"'),
  ('IMD0030', '( DIM0541.1 OU ECT2303 )', '{"operador": "OU", "condicoes": ["DIM0541.1", "ECT2303"]}')
) AS v(codigo, original, logica)
JOIN public.materias m ON m.universidade = 'ufrn' AND m.codigo_materia = v.codigo;

-- Horários no layout da UFRN (M1 às 07:00, M1-M6). ECT2101 01 usa M5/M6, que o código da UnB ainda descarta.
INSERT INTO public.turmas (id_materia, turma, docente, horario, local, ano_periodo,
                           vagas_ofertadas, vagas_ocupadas, vagas_sobrando)
SELECT m.id_materia, v.turma, v.docente, v.horario, v.local, '2026.2', v.ofertadas, NULL, NULL
FROM (VALUES
  ('ECT2101', '01', 'DOCENTE FICTICIO UFRN 1', '246M56', 'SETOR IV A-1', 80),
  ('ECT2102', '01', 'DOCENTE FICTICIO UFRN 1', '246T12', 'SETOR IV A-1', 80),
  ('ECT2303', '01', 'DOCENTE FICTICIO UFRN 2', '35M34', 'SETOR IV B-2', 60),
  ('DIM0541.1', '01', 'DOCENTE FICTICIO UFRN 3', '24T34', 'IMD A-101', 45),
  ('DIM0542', '01', 'DOCENTE FICTICIO UFRN 3', '35T34', 'IMD A-101', 45),
  ('IMD0030', '01', 'DOCENTE FICTICIO UFRN 4', '6M1234', 'IMD B-202', 40)
) AS v(codigo, turma, docente, horario, local, ofertadas)
JOIN public.materias m ON m.universidade = 'ufrn' AND m.codigo_materia = v.codigo;

-- Usuário da UFRN (users.universidade só o backend altera; aqui o seed roda como postgres).
INSERT INTO auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
                        raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
                        confirmation_token, recovery_token, email_change, email_change_token_new)
VALUES ('00000000-0000-0000-0000-000000000000', '00000000-0000-4000-8000-000000000002',
        'authenticated', 'authenticated', 'aluno.ufrn@nofluxo.local',
        extensions.crypt('nofluxo-local', extensions.gen_salt('bf')), now(),
        '{"provider": "email", "providers": ["email"]}', '{"name": "Aluno UFRN Local"}', now(), now(),
        '', '', '', '');

INSERT INTO auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
VALUES ('00000000-0000-4000-8000-000000000002', '00000000-0000-4000-8000-000000000002',
        '00000000-0000-4000-8000-000000000002', 'email',
        '{"sub": "00000000-0000-4000-8000-000000000002", "email": "aluno.ufrn@nofluxo.local", "email_verified": true}',
        now(), now(), now());

INSERT INTO public.users (email, nome_completo, auth_id, universidade)
VALUES ('aluno.ufrn@nofluxo.local', 'Aluno UFRN Local', '00000000-0000-4000-8000-000000000002', 'ufrn');

COMMIT;
