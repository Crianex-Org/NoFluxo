-- Unidades academicas + campus dos cursos (Dados Abertos UnB, grupo Ensino)
-- Gerado por scraping_campus_unidade.py -- revisar antes de rodar.
-- fonte: cursos-de-graduacao / Cursos de Graduação 08-2024.csv (criado em 2024-08-24T08:00:00.705988) https://dados.unb.br/dataset/cbae3cab-650f-487e-b936-0a5576ff757b/resource/94137c3f-11cb-4e62-b019-9b01a3e1f62c/download/cursos-de-graduao-08-2024.csv
-- fonte: unidades-academicas / Unidades Acadêmicas 12-2025.csv (criado em 2025-12-17T08:02:30.371270) https://dados.unb.br/dataset/5881da46-7c0f-4692-8177-3aaba369d9dc/resource/dd60b969-3785-43df-8713-192867c94063/download/unidades-acadmicas-12-2025.csv

begin;

create table if not exists public.unidades (
  id_unidade integer primary key,
  nome text not null,
  sigla text,
  tipo_organizacional text,
  id_unidade_pai integer references public.unidades (id_unidade)
);
alter table public.unidades enable row level security;
drop policy if exists unidades_select_public on public.unidades;
create policy unidades_select_public on public.unidades
  for select to anon, authenticated using (true);
grant select on public.unidades to anon, authenticated;
grant all on public.unidades to service_role;

insert into public.unidades (id_unidade, nome, sigla, tipo_organizacional, id_unidade_pai) values
  (69, 'REITORIA', 'GRE', 'CENTRO', NULL),
  (130, 'DECANATO DE ENSINO DE GRADUACAO / DEG', 'DEG', 'PRÓ-REITORIA', 69),
  (140, 'SECRETARIA DE ADMINISTRACAO ACADEMICA', 'SAA', 'CENTRO', NULL),
  (158, 'DECANATO EXTENSÃO', 'DEX', 'PRÓ-REITORIA', 69),
  (170, 'DECANATO DE PÓS-GRADUAÇÃO / DPG', 'DPG', 'PRÓ-REITORIA', 69),
  (288, 'HOSP-HOSPITAL UNIVERSITÁRIO DE BRASÍLIA', 'HUB', 'CENTRO', NULL),
  (314, 'CENTRO DE EXCELÊNCIA EM TURISMO', 'CET', 'CENTRO', 69),
  (315, 'CENTRO INTERNACIONAL DE FÍSICA', 'CIF', 'CENTRO', 524),
  (316, 'CENTRO INTEGRADO ORDENAMENTO TERRITORIAL', 'CIORD', 'CENTRO', 69),
  (323, 'FACULDADE ECONOMIA,  ADMINISTRAÇÃO,  CONTABILIDADE E  GEST POL PÚBLICAS', 'FACE', 'CENTRO', NULL),
  (327, 'DEPTO ADMINISTRAÇÃO', 'ADM', 'DEPARTAMENTO', 323),
  (333, 'DEPTO CIÊNCIAS CONTÁBEIS ATUARIAIS', 'CCA', 'DEPARTAMENTO', 323),
  (343, 'FACULDADE DE COMUNICAÇÃO', 'FAC', 'CENTRO', NULL),
  (345, 'DEPARTAMENTO DE COMUNICAÇÃO ORGANIZACIONAL/COM', 'FAC/COM', 'DEPARTAMENTO', 343),
  (351, 'DEPARTAMENTO DE AUDIOVISUAIS E PUBLICIDADE/DAP', 'FAC/DAP', 'DEPARTAMENTO', 343),
  (352, 'DEPARTAMENTO DE JORNALISMO/JOR', 'FAC/JOR', 'DEPARTAMENTO', 343),
  (353, 'FACULDADE DE ARQUITETURA E URBANISMO', 'FAU', 'CENTRO', NULL),
  (360, 'DEPTO PROJETOS EXPRES REPRES ARQ E URBAN', 'PRO', 'DEPARTAMENTO', 353),
  (361, 'DEPTO TECNOLOGIA ARQUITETURA URBANISMO', 'TEC', 'DEPARTAMENTO', 353),
  (362, 'DEPTO TEORIA HISTORIA ARQUIT E URBANISM', 'THAU', 'DEPARTAMENTO', 353),
  (363, 'FACULDADE DE AGRONOMIA E MEDICINA VETERINÁRIA', 'FAV', 'CENTRO', NULL),
  (370, 'FACULDADE DE DIREITO', 'FDD', 'CENTRO', NULL),
  (381, 'FACULDADE DE EDUCAÇÃO', 'FED', 'UNIVERSIDADE', 69),
  (390, 'DEPARTAMENTO DE MÉTODOS E TÉCNICAS', 'FE/MTC', 'DEPARTAMENTO', 381),
  (391, 'DEPARTAMENTO DE POLÍTICAS PÚBLICAS E GESTÃO DA EDUCAÇÃO', 'FE/PGE', 'DEPARTAMENTO', 381),
  (392, 'DEPARTAMENTO DE TEORIA E FUNDAMENTOS', 'FE/TEF', 'DEPARTAMENTO', 381),
  (393, 'FACULDADE DE EDUCAÇÃO FÍSICA', 'FEF', 'CENTRO', NULL),
  (400, 'CENTRO OLIMPICO', 'FEF/CO', 'CENTRO', 393),
  (402, 'FACULDADE DE MEDICINA', 'FMD', 'CENTRO', NULL),
  (410, 'FACULDADE DE CIÊNCIAS DA SAÚDE', 'FCS', 'CENTRO', NULL),
  (420, 'DEPTO SAUDE COLETIVA', 'DSC', 'DIRETORIA', 410),
  (422, 'DEPTO ENFERMAGEM', 'ENF', 'DEPARTAMENTO', 410),
  (424, 'DEPTO NUTRICAO', 'NUT', 'DEPARTAMENTO', 410),
  (427, 'DEPTO ODONTOLOGIA', 'ODT', 'DEPARTAMENTO', 410),
  (429, 'FACULDADE DE TECNOLOGIA', 'FTD', 'CENTRO', NULL),
  (433, 'DEPTO ENGENHARIA FLORESTAL', 'EFL', 'CENTRO', 429),
  (437, 'DEPTO ENGENHARIA CIVIL E AMBIENTAL', 'ENC', 'UNIVERSIDADE', 429),
  (443, 'DEPTO ENGENHARIA ELETRICA', 'ENE', 'CENTRO', 429),
  (449, 'DEPARTAMENTO DE ENGENHARIA MECANICA', 'ENM', 'CENTRO', 429),
  (455, 'INSTITUTO DE CIÊNCIAS BIOLÓGICAS', 'ICB', 'CENTRO', NULL),
  (462, 'DEPTO BOTÂNICA', 'BOT', 'CENTRO', 455),
  (464, 'DEPTO BIOLOGIA CELULAR', 'CEL', 'CENTRO', 455),
  (466, 'DEPTO CIÊNCIAS FISIOLÓGICAS', 'CFS', 'CENTRO', 455),
  (467, 'DEPTO ECOLOGIA', 'ECL', 'CENTRO', 455),
  (469, 'DEPTO FITOPATOLOGIA', 'FIT', 'CENTRO', 455),
  (471, 'DEPTO GENÉTICA E MORFOLOGIA', 'GEM', 'CENTRO', 455),
  (472, 'DEPTO ZOOLOGIA', 'ZOO', 'CENTRO', 455),
  (473, 'INSTITUTO DE CIÊNCIAS SOCIAIS', 'ICS', 'CENTRO', NULL),
  (479, 'DEPARTAMENTO DE ESTUDOS LATINO AMERICANO', 'ELA', 'CENTRO', 473),
  (481, 'DEPTO ANTROPOLOGIA', 'DAN', 'CENTRO', 473),
  (483, 'DEPARTAMENTO DE SOCIOLOGIA', 'SOL', 'CENTRO', 473),
  (485, 'INSTITUTO DE ARTES', 'IDA1', 'CENTRO', NULL),
  (492, 'DEPTO ARTES CÊNICAS', 'CEN', 'CENTRO', 485),
  (495, 'DEPTO MÚSICA', 'MUS', 'CENTRO', 485),
  (498, 'DEPTO ARTES VISUAIS', 'VIS', 'CENTRO', 485),
  (504, 'INSTITUTO DE CIÊNCIAS EXATAS', 'ICE', 'CENTRO', NULL),
  (508, 'DEPTO CIÊNCIAS DA COMPUTAÇÃO', 'CIC', 'CENTRO', 504),
  (514, 'DEPTO ESTATÍSTICA', 'EST', 'CENTRO', 504),
  (518, 'DEPARTAMENTO DE MATEMÁTICA', 'MAT', 'CENTRO', 504),
  (524, 'INSTITUTO DE FÍSICA', 'IFD', 'CENTRO', NULL),
  (533, 'INSTITUTO DE GEOCIÊNCIAS', 'IGD', 'CENTRO', NULL),
  (542, 'OBSERVATÓRIO SISMOLÓGICO', 'SIS', 'CENTRO', 533),
  (544, 'INSTITUTO DE CIÊNCIAS HUMANAS', 'ICH', 'CENTRO', NULL),
  (548, 'DEPTO ECONOMIA', 'ECO', 'SECRETARIA ADMINISTRATIVA', 323),
  (552, 'DEPTO FILOSOFIA', 'FIL', 'CENTRO', 544),
  (555, 'DEPTO GEOGRAFIA', 'GEA', 'CENTRO', 544),
  (559, 'DEPTO HISTÓRIA', 'HIS', 'CENTRO', 544),
  (563, 'DEPTO SERVIÇO SOCIAL', 'SER', 'CENTRO', 544),
  (567, 'INSTITUTO DE LETRAS', 'ILD', 'CENTRO', NULL),
  (574, 'DEPTO LÍNGUAS ESTRANGEIRAS E TRADUÇÃO', 'LET', 'CENTRO', 567),
  (578, 'DEPTO LINGUISTICA, PORT. LING. CLASSICAS', 'LIP', 'CENTRO', 567),
  (580, 'DEPTO TEORIA LITERÁRIA E LITERATURA', 'TEL', 'CENTRO', 567),
  (583, 'INSTITUTO DE PSICOLOGIA', 'IPD', 'CENTRO', NULL),
  (590, 'CENTRO ATENDIM ESTUDOS PSICOLÓGICOS', 'IP/CAEP', 'CENTRO', 583),
  (592, 'DEPARTAMENTO DE PSICOLOGIA CLÍNICA', 'PCL', 'CENTRO', 583),
  (593, 'DEPTO PSICOLOGIA ESCOLAR DESENVOLVIMENTO', 'PED', 'CENTRO', 583),
  (594, 'DEPTO PROCESSOS PSICOLÓGICOS BÁSICOS', 'PPB', 'CENTRO', 583),
  (596, 'DEPTO PSICOLOGIA SOCIAL E DO TRABALHO', 'PST', 'CENTRO', 583),
  (610, 'INSTITUTO DE QUÍMICA', 'IQD', 'CENTRO', NULL),
  (640, 'CENTRO DE DESENVOLVIMENTO SUSTENTÁVEL', 'CDS', 'CENTRO', 69),
  (643, 'DIRETORIA DO CENTRO DE APOIO AO DESENVOLVIMENTO TECNOLÓGICO', 'DPI/CDT', 'CENTRO', NULL),
  (650, 'CENTRO ESTUDOS AVANÇADOS MULTIDISCIPLIN', 'CEAM', 'CENTRO', 69),
  (655, 'CENTRO FORMACAO REC HUMANOS EM TRANSPORT', 'FT/CEFTRU', 'CENTRO', 429),
  (659, 'CENTRO REF. CONS. NATU. RECUP. A. DEGRAD', 'CRAD', 'CENTRO', 69),
  (660, 'DEPARTAMENTO DE DESIGN (11.01.01.14.04)', 'DIN', 'CENTRO', 485),
  (663, 'CENTRO POL. DIR. ECON. E TECNO. CIMUNIC.', 'CCOM/FAC', 'CENTRO', 69),
  (666, 'FACULDADE DE PLANALTINA', 'FUP', 'CENTRO', 69),
  (668, 'INSTITUTO DE CIÊNCIA POLÍTICA', 'IPOL', 'CENTRO', NULL),
  (669, 'INSTITUTO DE RELAÇÕES INTERNACIONAIS', 'IREL', 'CENTRO', NULL),
  (671, 'CENTRO PESQ. APLIC. BAMBU FIBRAS NATURAI', 'FAU / CPAB', 'CENTRO', 353),
  (672, 'CAMPUS UNB CEILÂNDIA: FACULDADE DE CIENCIAS E TECNOLOGIAS EM SAÚDE', 'FCTS', 'CENTRO', 69),
  (673, 'CAMPUS UNB GAMA: FACULDADE DE CIÊNCIAS E TECNOLOGIAS EM ENGENHARIA', 'FCTE', 'CENTRO', 69),
  (674, 'FACULDADE DE CIÊNCIA DA INFORMAÇÃO', 'FCI', 'UNIVERSIDADE', 69),
  (677, 'CENTRO UNB CERRADO', 'CER', 'CENTRO', 69),
  (678, 'DEPARTAMENTO DE FARMACIA', 'FAR', 'DEPARTAMENTO', 410),
  (760, 'DEPTO ENGENHARIA DE PRODUCAO', 'EPR', 'CENTRO', 429),
  (791, 'DEPARTAMENTO DE GESTAO DE POLITICAS PUBL', 'GPP', 'DEPARTAMENTO', 323),
  (794, 'FACE GESTÃO DE POLÍTICAS PÚBLICAS/GPP', 'FACE/GPP', 'UNIVERSIDADE', 323),
  (1080, 'PARQUE CIENTÍFICO E TECNOLÓGICO DA UNB', 'PCTEC', 'UNIVERSIDADE', 69),
  (1448, 'CENTRO INTERNACIONAL DE BIOÉTICA E HUMANIDADES', 'CIBH', 'CENTRO', 69),
  (1615, 'PARQUE DE INOVAÇÃO E SUSTENTABILIDADE DO AMBIENTE CONSTRUÍDO', 'PCTEC/PISAC', 'UNIVERSIDADE', 1080)
on conflict (id_unidade) do update set nome = excluded.nome, sigla = excluded.sigla, tipo_organizacional = excluded.tipo_organizacional, id_unidade_pai = excluded.id_unidade_pai;

alter table public.cursos add column if not exists campus text;
alter table public.cursos add column if not exists id_unidade integer references public.unidades (id_unidade);
alter table public.cursos add column if not exists id_curso_sigaa bigint;

update public.cursos set campus = 'Darcy', id_unidade = 495, id_curso_sigaa = 414453 where id_curso = 1;  -- EDUCAÇÃO ARTÍSTICA - MÚSICA (nome_grau)
update public.cursos set campus = 'Darcy', id_unidade = 352, id_curso_sigaa = 414164 where id_curso = 2;  -- COMUNICAÇÃO SOCIAL - JORNALISMO (nome_grau)
update public.cursos set campus = 'Darcy', id_unidade = 495, id_curso_sigaa = 414459 where id_curso = 434;  -- MUSICA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 578, id_curso_sigaa = 414849 where id_curso = 698;  -- LINGUA DE SINAIS BRASILEIRA - PORTUGUES COMO SEGUNDA LINGUA (opcao_sigaa)
update public.cursos set campus = 'Planaltina', id_unidade = 666, id_curso_sigaa = 414886 where id_curso = 761;  -- EDUCACAO DO CAMPO - MATEMATICA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 352, id_curso_sigaa = 414165 where id_curso = 850;  -- JORNALISMO (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 524, id_curso_sigaa = 414664 where id_curso = 931;  -- FISICA (opcao_sigaa)
update public.cursos set campus = NULL, id_unidade = 393, id_curso_sigaa = 15958221 where id_curso = 1000;  -- EDUCACAO FISICA - CICLO BASICO (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 524, id_curso_sigaa = 414663 where id_curso = 1112;  -- FISICA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 524, id_curso_sigaa = 414657 where id_curso = 1147;  -- FISICA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 524, id_curso_sigaa = 414662 where id_curso = 1155;  -- FISICA COMPUTACIONAL (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 533, id_curso_sigaa = 414677 where id_curso = 1228;  -- GEOLOGIA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 533, id_curso_sigaa = 414669 where id_curso = 1236;  -- GEOFISICA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 518, id_curso_sigaa = 414638 where id_curso = 1325;  -- MATEMATICA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 518, id_curso_sigaa = 414639 where id_curso = 1341;  -- MATEMATICA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 518, id_curso_sigaa = 414640 where id_curso = 1368;  -- MATEMATICA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 498, id_curso_sigaa = 414553 where id_curso = 1376;  -- ARTES VISUAIS (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 610, id_curso_sigaa = 414870 where id_curso = 1449;  -- QUIMICA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 610, id_curso_sigaa = 414871 where id_curso = 1503;  -- QUIMICA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 610, id_curso_sigaa = 414873 where id_curso = 1589;  -- QUIMICA TECNOLOGICA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 514, id_curso_sigaa = 414620 where id_curso = 1716;  -- ESTATISTICA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 508, id_curso_sigaa = 414610 where id_curso = 1741;  -- ENGENHARIA DE COMPUTACAO (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 508, id_curso_sigaa = 414599 where id_curso = 1856;  -- CIENCIA DA COMPUTACAO (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 508, id_curso_sigaa = 414608 where id_curso = 1899;  -- COMPUTACAO (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 455, id_curso_sigaa = 414391 where id_curso = 2216;  -- CIENCIAS BIOLOGICAS (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 455, id_curso_sigaa = 414392 where id_curso = 2259;  -- CIENCIAS BIOLOGICAS (opcao_sigaa)
update public.cursos set campus = 'Planaltina', id_unidade = 666, id_curso_sigaa = 702702 where id_curso = 2283;  -- CIENCIAS NATURAIS (opcao_sigaa)
update public.cursos set campus = 'Planaltina', id_unidade = 666, id_curso_sigaa = 702703 where id_curso = 2291;  -- CIENCIAS NATURAIS (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 533, id_curso_sigaa = 414667 where id_curso = 2321;  -- CIENCIAS AMBIENTAIS (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 583, id_curso_sigaa = 414960 where id_curso = 2712;  -- PSICOLOGIA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 583, id_curso_sigaa = 414961 where id_curso = 2721;  -- PSICOLOGIA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 583, id_curso_sigaa = 414962 where id_curso = 2739;  -- PSICOLOGIA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 455, id_curso_sigaa = 414371 where id_curso = 2771;  -- BIOTECNOLOGIA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 479, id_curso_sigaa = 414404 where id_curso = 3115;  -- CIENCIAS SOCIAIS - LATINO-AMERICANAS (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 483, id_curso_sigaa = 414425 where id_curso = 3123;  -- CIENCIAS SOCIAIS - SOCIOLOGIA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 481, id_curso_sigaa = 414407 where id_curso = 3131;  -- CIENCIAS SOCIAIS - ANTROPOLOGIA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 483, id_curso_sigaa = 702695 where id_curso = 3166;  -- CIENCIAS SOCIAIS (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 548, id_curso_sigaa = 414699 where id_curso = 3221;  -- CIENCIAS ECONOMICAS (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 552, id_curso_sigaa = 414713 where id_curso = 3336;  -- FILOSOFIA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 552, id_curso_sigaa = 414714 where id_curso = 3344;  -- FILOSOFIA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 552, id_curso_sigaa = 414715 where id_curso = 3352;  -- FILOSOFIA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 559, id_curso_sigaa = 702700 where id_curso = 3417;  -- HISTORIA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 559, id_curso_sigaa = 414745 where id_curso = 3425;  -- HISTORIA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 559, id_curso_sigaa = 414748 where id_curso = 3476;  -- HISTORIA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 563, id_curso_sigaa = 414764 where id_curso = 3514;  -- SERVICO SOCIAL (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 563, id_curso_sigaa = 414765 where id_curso = 3522;  -- SERVICO SOCIAL (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 669, id_curso_sigaa = 414899 where id_curso = 3727;  -- RELACOES INTERNACIONAIS (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 555, id_curso_sigaa = 414730 where id_curso = 3841;  -- GEOGRAFIA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 555, id_curso_sigaa = 414731 where id_curso = 3859;  -- GEOGRAFIA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 555, id_curso_sigaa = 414687 where id_curso = 3867;  -- GEOGRAFIA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 574, id_curso_sigaa = 414823 where id_curso = 4090;  -- LINGUAS ESTRANGEIRAS APLICADAS - MSI (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 578, id_curso_sigaa = 414843 where id_curso = 4111;  -- LETRAS - LINGUA PORTUGUESA E RESPECTIVA LITERATURA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 578, id_curso_sigaa = 414844 where id_curso = 4120;  -- LETRAS - LINGUA PORTUGUESA E RESPECTIVA LITERATURA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 578, id_curso_sigaa = 414845 where id_curso = 4146;  -- LETRAS - LINGUA PORTUGUESA E RESPECTIVA LITERATURA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 574, id_curso_sigaa = 414782 where id_curso = 4154;  -- LETRAS - LINGUA ESPANHOLA E LITERATURA ESPANHOLA E HISPANO-AMERICANA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 574, id_curso_sigaa = 414795 where id_curso = 4219;  -- LETRAS - LINGUA FRANCESA E RESPECTIVA LITERATURA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 574, id_curso_sigaa = 414796 where id_curso = 4227;  -- LETRAS - LINGUA FRANCESA E RESPECTIVA LITERATURA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 574, id_curso_sigaa = 414809 where id_curso = 4316;  -- LETRAS - LINGUA INGLESA E RESPECTIVA LITERATURA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 574, id_curso_sigaa = 702701 where id_curso = 4324;  -- LETRAS - LINGUA INGLESA E RESPECTIVA LITERATURA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 578, id_curso_sigaa = 414848 where id_curso = 4430;  -- LETRAS - PORTUGUES DO BRASIL COMO SEGUNDA LINGUA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 574, id_curso_sigaa = 414822 where id_curso = 4511;  -- LETRAS - TRADUCAO - INGLES (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 574, id_curso_sigaa = 414813 where id_curso = 4529;  -- LETRAS - TRADUCAO - FRANCES (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 574, id_curso_sigaa = 414779 where id_curso = 4553;  -- LETRAS - LINGUA E LITERATURA JAPONESA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 567, id_curso_sigaa = 414775 where id_curso = 4626;  -- LETRAS - TRADUCAO - ESPANHOL (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 567, id_curso_sigaa = 414772 where id_curso = 4910;  -- LETRAS - LINGUA PORTUGUESA E RESPECTIVA LITERATURA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 498, id_curso_sigaa = 434774 where id_curso = 4936;  -- ARTES VISUAIS (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 353, id_curso_sigaa = 414180 where id_curso = 5126;  -- ARQUITETURA E URBANISMO (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 485, id_curso_sigaa = 694213 where id_curso = 5151;  -- TEATRO (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 495, id_curso_sigaa = 414465 where id_curso = 5223;  -- MUSICA - CANTO (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 495, id_curso_sigaa = 414523 where id_curso = 5258;  -- MUSICA - TROMPETE (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 495, id_curso_sigaa = 414479 where id_curso = 5266;  -- MUSICA - CONTRABAIXO (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 495, id_curso_sigaa = 414509 where id_curso = 5274;  -- MUSICA - SAXOFONE (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 495, id_curso_sigaa = 414533 where id_curso = 5282;  -- MUSICA - VIOLAO (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 492, id_curso_sigaa = 414436 where id_curso = 5371;  -- ARTES CENICAS - INTERPRETACAO TEATRAL (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 660, id_curso_sigaa = 414970 where id_curso = 5380;  -- DESIGN - PROGRAMACAO VISUAL (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 660, id_curso_sigaa = 414971 where id_curso = 5398;  -- DESIGN - PROJETO DO PRODUTO (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 495, id_curso_sigaa = 414430 where id_curso = 5509;  -- MUSICA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 495, id_curso_sigaa = 414538 where id_curso = 5517;  -- MUSICA - VIOLINO (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 495, id_curso_sigaa = 414528 where id_curso = 5525;  -- MUSICA - VIOLA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 495, id_curso_sigaa = 414543 where id_curso = 5533;  -- MUSICA - VIOLONCELO (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 495, id_curso_sigaa = 414469 where id_curso = 5541;  -- MUSICA - CLARINETA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 495, id_curso_sigaa = 414495 where id_curso = 5550;  -- MUSICA - OBOE (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 495, id_curso_sigaa = 1841275 where id_curso = 5568;  -- MUSICA - TROMPA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 495, id_curso_sigaa = 414484 where id_curso = 5576;  -- MUSICA - FAGOTE (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 495, id_curso_sigaa = 414489 where id_curso = 5584;  -- MUSICA - FLAUTA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 495, id_curso_sigaa = 414500 where id_curso = 5592;  -- MUSICA - PIANO (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 495, id_curso_sigaa = 414460 where id_curso = 5606;  -- MUSICA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 495, id_curso_sigaa = 414473 where id_curso = 5614;  -- MUSICA - COMPOSICAO (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 495, id_curso_sigaa = 702698 where id_curso = 5622;  -- MUSICA - REGENCIA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 495, id_curso_sigaa = 414513 where id_curso = 5631;  -- MUSICA - TROMBONE (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 498, id_curso_sigaa = 414552 where id_curso = 5649;  -- ARTES VISUAIS (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 498, id_curso_sigaa = 414553 where id_curso = 5657;  -- ARTES VISUAIS (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 498, id_curso_sigaa = 414551 where id_curso = 5665;  -- ARTES VISUAIS (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 353, id_curso_sigaa = 414181 where id_curso = 5673;  -- ARQUITETURA E URBANISMO (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 492, id_curso_sigaa = 414437 where id_curso = 5711;  -- ARTES CENICAS (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 492, id_curso_sigaa = 702696 where id_curso = 5720;  -- ARTES CENICAS (opcao_sigaa)
update public.cursos set campus = 'Gama', id_unidade = 673, id_curso_sigaa = 414915 where id_curso = 6009;  -- ENGENHARIA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 760, id_curso_sigaa = 414326 where id_curso = 6017;  -- ENGENHARIA DE PRODUCAO (opcao_sigaa)
update public.cursos set campus = 'Gama', id_unidade = 673, id_curso_sigaa = 414926 where id_curso = 6131;  -- ENGENHARIA ELETRONICA (opcao_sigaa)
update public.cursos set campus = 'Planaltina', id_unidade = 666, id_curso_sigaa = 414888 where id_curso = 6157;  -- GESTAO AMBIENTAL (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 363, id_curso_sigaa = 414196 where id_curso = 6165;  -- AGRONOMIA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 363, id_curso_sigaa = 414202 where id_curso = 6181;  -- MEDICINA VETERINARIA (opcao_sigaa)
update public.cursos set campus = 'Planaltina', id_unidade = 666, id_curso_sigaa = 414889 where id_curso = 6190;  -- GESTAO DO AGRONEGOCIO (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 437, id_curso_sigaa = 414350 where id_curso = 6220;  -- ENGENHARIA CIVIL (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 437, id_curso_sigaa = 414345 where id_curso = 6254;  -- ENGENHARIA AMBIENTAL E SANITARIA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 363, id_curso_sigaa = 414198 where id_curso = 6262;  -- GESTAO DE AGRONEGOCIOS (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 314, id_curso_sigaa = 414088 where id_curso = 6271;  -- TURISMO (opcao_sigaa)
update public.cursos set campus = 'Gama', id_unidade = 673, id_curso_sigaa = 414922 where id_curso = 6289;  -- ENGENHARIA DE ENERGIA (opcao_sigaa)
update public.cursos set campus = 'Gama', id_unidade = 673, id_curso_sigaa = 414919 where id_curso = 6297;  -- ENGENHARIA AUTOMOTIVA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 443, id_curso_sigaa = 414360 where id_curso = 6335;  -- ENGENHARIA ELETRICA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 443, id_curso_sigaa = 414330 where id_curso = 6351;  -- ENGENHARIA DE REDES DE COMUNICACAO (opcao_sigaa)
update public.cursos set campus = 'Gama', id_unidade = 673, id_curso_sigaa = 414924 where id_curso = 6360;  -- ENGENHARIA DE SOFTWARE (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 449, id_curso_sigaa = 414368 where id_curso = 6424;  -- ENGENHARIA MECANICA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 433, id_curso_sigaa = 414342 where id_curso = 6521;  -- ENGENHARIA FLORESTAL (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 429, id_curso_sigaa = 414333 where id_curso = 6912;  -- ENGENHARIA MECATRONICA - CONTROLE E AUTOMACAO (opcao_sigaa)
update public.cursos set campus = 'Ceilândia', id_unidade = 672, id_curso_sigaa = 414906 where id_curso = 7013;  -- FARMACIA (opcao_sigaa)
update public.cursos set campus = 'Ceilândia', id_unidade = 672, id_curso_sigaa = 414902 where id_curso = 7072;  -- ENFERMAGEM (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 402, id_curso_sigaa = 414280 where id_curso = 7111;  -- MEDICINA (opcao_sigaa)
update public.cursos set campus = 'Ceilândia', id_unidade = 672, id_curso_sigaa = 414908 where id_curso = 7137;  -- FISIOTERAPIA (opcao_sigaa)
update public.cursos set campus = 'Ceilândia', id_unidade = 672, id_curso_sigaa = 414914 where id_curso = 7145;  -- TERAPIA OCUPACIONAL (opcao_sigaa)
update public.cursos set campus = 'Ceilândia', id_unidade = 672, id_curso_sigaa = 414912 where id_curso = 7153;  -- SAUDE COLETIVA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 420, id_curso_sigaa = 414291 where id_curso = 7161;  -- SAUDE COLETIVA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 427, id_curso_sigaa = 414321 where id_curso = 7218;  -- ODONTOLOGIA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 393, id_curso_sigaa = 414274 where id_curso = 7315;  -- EDUCACAO FISICA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 393, id_curso_sigaa = 414275 where id_curso = 7323;  -- EDUCACAO FISICA (nome_grau_turno)
update public.cursos set campus = 'Darcy', id_unidade = 422, id_curso_sigaa = 414295 where id_curso = 7412;  -- ENFERMAGEM (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 424, id_curso_sigaa = 414314 where id_curso = 7510;  -- NUTRICAO (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 678, id_curso_sigaa = 414287 where id_curso = 7609;  -- FARMACIA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 678, id_curso_sigaa = 414286 where id_curso = 7692;  -- FARMACIA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 327, id_curso_sigaa = 414112 where id_curso = 8117;  -- ADMINISTRACAO (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 327, id_curso_sigaa = 414099 where id_curso = 8150;  -- ADMINISTRACAO (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 791, id_curso_sigaa = 414093 where id_curso = 8184;  -- GESTAO DE POLITICAS PUBLICAS (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 674, id_curso_sigaa = 414931 where id_curso = 8192;  -- ARQUIVOLOGIA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 674, id_curso_sigaa = 414940 where id_curso = 8222;  -- BIBLIOTECONOMIA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 674, id_curso_sigaa = 702704 where id_curso = 8265;  -- MUSEOLOGIA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 351, id_curso_sigaa = 414156 where id_curso = 8338;  -- COMUNICACAO SOCIAL - PUBLICIDADE E PROPAGANDA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 351, id_curso_sigaa = 414151 where id_curso = 8354;  -- COMUNICACAO SOCIAL - AUDIOVISUAL (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 345, id_curso_sigaa = 414137 where id_curso = 8362;  -- COMUNICACAO SOCIAL - COMUNICACAO ORGANIZACIONAL (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 370, id_curso_sigaa = 414220 where id_curso = 8486;  -- DIREITO (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 333, id_curso_sigaa = 414130 where id_curso = 8516;  -- CIENCIAS CONTABEIS (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 333, id_curso_sigaa = 414131 where id_curso = 8583;  -- CIENCIAS CONTABEIS (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 668, id_curso_sigaa = 414892 where id_curso = 8591;  -- CIENCIA POLITICA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 370, id_curso_sigaa = 414221 where id_curso = 8885;  -- DIREITO (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 381, id_curso_sigaa = 414229 where id_curso = 9229;  -- PEDAGOGIA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 381, id_curso_sigaa = 414230 where id_curso = 9245;  -- PEDAGOGIA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 381, id_curso_sigaa = 414231 where id_curso = 9296;  -- PEDAGOGIA (opcao_sigaa)
update public.cursos set campus = 'Planaltina', id_unidade = 666, id_curso_sigaa = 414885 where id_curso = 9628;  -- EDUCACAO DO CAMPO - LINGUAGENS, ARTES E LITERATURA (opcao_sigaa)
update public.cursos set campus = 'Planaltina', id_unidade = 666, id_curso_sigaa = 414881 where id_curso = 9636;  -- EDUCACAO DO CAMPO - CIENCIAS DA NATUREZA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 393, id_curso_sigaa = 414276 where id_curso = 60810;  -- EDUCACAO FISICA (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 498, id_curso_sigaa = 414435 where id_curso = 60828;  -- TEORIA, CRITICA E HISTORIA DA ARTE (opcao_sigaa)
update public.cursos set campus = 'Gama', id_unidade = 673, id_curso_sigaa = 414916 where id_curso = 60836;  -- ENGENHARIA AEROESPACIAL (opcao_sigaa)
update public.cursos set campus = 'Darcy', id_unidade = 610, id_curso_sigaa = 414862 where id_curso = 60844;  -- ENGENHARIA QUIMICA (opcao_sigaa)
update public.cursos set campus = 'Ceilândia', id_unidade = 672, id_curso_sigaa = 414909 where id_curso = 60852;  -- FONOAUDIOLOGIA (opcao_sigaa)
commit;

-- conferencia:
-- select campus, count(*) from public.cursos group by 1 order by 2 desc;
-- select * from public.cursos where campus is null;
