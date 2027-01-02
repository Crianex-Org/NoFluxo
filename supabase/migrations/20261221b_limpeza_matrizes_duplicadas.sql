-- Limpeza de matrizes penduradas no curso errado (investigacao de 21/12/2026).
--  * 10 matrizes com espaco no fim do nome, copias de matrizes do curso certo;
--  * matriz 822 (2684/2, Turismo a distancia) presa no Turismo presencial (6271).
-- O curso 2684 nasce sem campus/unidade: nao consta nos Dados Abertos (08/2024).
-- Roda uma vez, em transacao; aborta se o banco nao estiver como o esperado.

begin;

create temporary table alvo (id_matriz bigint primary key) on commit drop;
insert into alvo values (316),(318),(319),(322),(348),(349),(378),(380),(384),(385);

do $$
declare n integer;
begin
  -- cada alvo tem o espaco no fim e uma gemea que cobre todas as suas materias
  select count(*) into n
  from public.matrizes m join alvo using (id_matriz)
  where m.curriculo_completo like '% '
    and exists (
      select 1 from public.matrizes g
      where g.id_matriz <> m.id_matriz
        and g.curriculo_completo = btrim(m.curriculo_completo)
        and not exists (
          select 1 from public.materias_por_curso a
          where a.id_matriz = m.id_matriz
            and not exists (
              select 1 from public.materias_por_curso b
              where b.id_matriz = g.id_matriz and b.id_materia = a.id_materia)));
  if n <> 10 then
    raise exception 'esperava 10 matrizes duplicadas, encontrei %', n;
  end if;

  if not exists (select 1 from public.matrizes
                 where id_matriz = 822 and id_curso = 6271
                   and curriculo_completo = '2684/2 - 2026.2') then
    raise exception 'matriz 822 nao esta como o esperado';
  end if;
end $$;

create table public.bkp_20261221_matrizes as
  select * from public.matrizes
  where id_matriz in (select id_matriz from alvo) or id_matriz = 822;
create table public.bkp_20261221_materias_por_curso as
  select * from public.materias_por_curso
  where id_matriz in (select id_matriz from alvo);

-- backup nao fica exposto pela API
alter table public.bkp_20261221_matrizes enable row level security;
alter table public.bkp_20261221_materias_por_curso enable row level security;
revoke all on public.bkp_20261221_matrizes,
  public.bkp_20261221_materias_por_curso from anon, authenticated;

delete from public.materias_por_curso
  where id_matriz in (select id_matriz from alvo);
delete from public.matrizes where id_matriz in (select id_matriz from alvo);

insert into public.cursos (id_curso, nome_curso, tipo_curso, turno)
  overriding system value
  values (2684, 'TURISMO', 'Bacharelado', 'DIURNO');
update public.matrizes set id_curso = 2684 where id_matriz = 822;

commit;
