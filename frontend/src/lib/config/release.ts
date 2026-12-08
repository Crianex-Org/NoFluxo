/**
 * Versão do "pacote de novidades" e do schema do fluxograma persistido.
 *
 * Como usar num release novo:
 * 1. Incremente RELEASE_ID (qualquer string nova reabre o modal 1x por usuário).
 * 2. Atualize RELEASE_NOVIDADES com o que mudou, na voz do usuário.
 * 3. Incremente FLUXOGRAMA_SCHEMA_VERSION SOMENTE se o dado salvo pelo upload
 *    ganhou informação nova (aí o modal pede reenvio do histórico para quem
 *    tem dado de versão anterior).
 */

/** Identificador deste release — mudar reabre o modal de novidades. */
export const RELEASE_ID = '2026-12.1';

/**
 * Versão do schema do fluxograma_atual salvo no upload.
 * v1: uploads antigos (sem o campo schema_version).
 * v2: equivalências do próprio histórico injetadas + módulo livre/extras.
 */
export const FLUXOGRAMA_SCHEMA_VERSION = 2;

import { ROUTES } from './routes';

/** Selo de versão exibido no topo do modal. */
export const RELEASE_VERSAO = 'V2.4.0';

export const RELEASE_TITULO = 'O NoFluxo ficou ainda melhor';

export const RELEASE_SUBTITULO =
	'Chegou a versão 2.4.0, a maior atualização até aqui. Olha o que você já pode usar.';

/** Ícones disponíveis para um destaque (mapeados no ReleaseNotesModal). */
export type IconeDestaque = 'grade' | 'ira' | 'perfil' | 'darcy' | 'curso';

/**
 * Novidades principais, em cartões. `href` + `cta` viram um atalho que fecha o
 * modal e leva direto à tela; sem eles o cartão é só informativo.
 */
export const RELEASE_DESTAQUES: {
	icone: IconeDestaque;
	titulo: string;
	texto: string;
	href?: string;
	cta?: string;
}[] = [
	{
		icone: 'grade',
		titulo: 'Montador de Grade renovado',
		texto:
			'Diga o semestre, os turnos e a carga. Ele monta opções de grade, mostra conflitos e janelas, e a turma que você escolhe fica travada.',
		href: ROUTES.MONTADOR_GRADE,
		cta: 'Montar minha grade'
	},
	{
		icone: 'ira',
		titulo: 'Simulador de IRA',
		texto:
			'Escolha as menções que você espera e veja o IRA semestre a semestre, com a conta explicada passo a passo.',
		href: ROUTES.SIMULADOR_IRA,
		cta: 'Simular meu IRA'
	},
	{
		icone: 'perfil',
		titulo: 'Seu perfil',
		texto: 'Resumo do curso, desempenho e previsão de formatura em um só lugar.',
		href: ROUTES.PERFIL,
		cta: 'Ver meu perfil'
	},
	{
		icone: 'darcy',
		titulo: 'A Darcy ficou mais inteligente',
		texto:
			'Nossa IA entende melhor o seu curso e os pré-requisitos, encontra matérias pelo nome, sugere grades dentro do Montador e guarda suas conversas.'
	},
	{
		icone: 'curso',
		titulo: 'Mudança de curso e dupla diplomação',
		texto:
			'Simule outro curso no seu fluxograma e veja os requisitos que você já atende. Vale sempre o edital.',
		href: ROUTES.MEU_FLUXOGRAMA,
		cta: 'Abrir meu fluxograma'
	}
];

/** Lista curta de melhorias menores ("E tem mais"). */
export const RELEASE_NOVIDADES: string[] = [
	'Plano de formatura exporta em PDF e PNG com as setas de pré-requisito',
	'Horas e IRA por semestre no plano de formatura',
	'Sua grade vira PDF ou imagem para compartilhar',
	'O sino avisa quando o suporte responde o seu chamado',
	'Importar o histórico ficou mais simples'
];

/**
 * Evento em destaque no topo do modal. Deixe `null` para ocultar.
 * `href` sem parâmetros de rastreamento de anúncio.
 */
export const RELEASE_EVENTO: {
	kicker: string;
	titulo: string;
	quando: string;
	onde: string;
	texto: string;
	destaque: string;
	href: string;
	cta: string;
} | null = null;

/** O que vem a seguir. Deixe `null` para ocultar. Sem data: é intenção, não promessa de prazo. */
export const RELEASE_FUTURO: { kicker: string; titulo: string; texto: string } | null = {
	kicker: 'Vem aí',
	titulo: 'O app do NoFluxo está quase pronto',
	texto:
		'Estamos terminando a construção do aplicativo para celular, e tem muita coisa nova a caminho. Queremos trazer o **futuro da gestão e da organização acadêmica** para a palma da sua mão.'
};

/**
 * Nota da equipe exibida no fim do modal. Trechos entre **asteriscos** viram
 * negrito e [texto](url) vira link. Deixe `agradecimento` vazio para ocultar
 * a seção num release futuro.
 */
export const RELEASE_NOTA_EQUIPE = {
	agradecimento:
		'Obrigado a cada estudante que usa, testa, manda sugestão e indica o NoFluxo. **São vocês que estão tornando esse sonho possível.**',
	lema: 'A vida do estudante não é linear. Cada estudante tem o seu próprio fluxo.',
	corpo:
		'Seguimos construindo junto com vocês. Continue mandando ideias pelo suporte: é assim que cada versão fica melhor.',
	assinatura: 'Nosso muito obrigado 💜 · Equipe do NoFluxo'
};
