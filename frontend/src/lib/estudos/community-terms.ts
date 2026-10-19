/**
 * Versão vigente das Regras da comunidade do NoFluxo dos Estudos.
 * Mostrada em /estudos/regras e comparada pelo backend/app com o aceite do usuário.
 * Ao mudar o texto das regras, atualize esta data.
 */
export const COMMUNITY_TERMS_VERSION = '2026-10-19';

/** Formata a versão (AAAA-MM-DD) como data por extenso em pt-BR. */
export function formatCommunityTermsVersion(version: string): string {
	const meses = [
		'janeiro',
		'fevereiro',
		'março',
		'abril',
		'maio',
		'junho',
		'julho',
		'agosto',
		'setembro',
		'outubro',
		'novembro',
		'dezembro'
	];
	const [ano, mes, dia] = version.split('-').map(Number);
	return `${dia} de ${meses[mes - 1]} de ${ano}`;
}
