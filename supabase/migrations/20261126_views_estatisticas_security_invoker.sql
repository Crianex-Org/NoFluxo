-- #441 (pentest): as views de estatística de matéria furavam o RLS.
--
-- Achado (2026-11-26, Supabase Security Advisor "Security Definer View", critical):
-- as duas views rodavam com o privilégio do dono (postgres), não de quem consulta.
-- Com a chave publicável servida pelo frontend de produção:
--   historicos_usuarios / avaliacoes_disciplinas  -> 0 linhas (RLS ok)
--   materias_estatisticas_historico               -> 4.579 linhas
--   materias_estatisticas_avaliacoes              -> 555 linhas
-- Os agregados saem do histórico de todos os alunos; matéria com n baixo pode
-- identificar aluno.
--
-- Consumidores: só o backend (SupabaseWrapper, chave secreta = service_role, que
-- ignora RLS). Nada no frontend, mcp_agent, DBA ou estudos lê essas views.
-- Com security_invoker, o backend continua igual e o público passa a ver 0 linhas.
--
-- As views foram criadas direto em produção e não estavam versionadas; esta
-- migration registra só a correção. Reverter: SET (security_invoker = off).

ALTER VIEW public.materias_estatisticas_historico SET (security_invoker = on);
ALTER VIEW public.materias_estatisticas_avaliacoes SET (security_invoker = on);

-- Ninguém no cliente usa as views: tira o acesso direto dos papéis públicos.
REVOKE ALL ON public.materias_estatisticas_historico FROM anon, authenticated;
REVOKE ALL ON public.materias_estatisticas_avaliacoes FROM anon, authenticated;
