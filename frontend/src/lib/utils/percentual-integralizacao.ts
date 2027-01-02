/**
 * Percentual cumprido, em inteiro e arredondado PARA BAIXO: 69,83% aparece como 69%.
 * Só chega a 100 quando realizado >= exigido: arredondar mostrava 100% com horas ainda
 * faltando (ex.: 3840 de 3855 h) e 70% para quem tem 69,83%.
 * Manter igual a `pct` em backend/src/services/integralizacao.service.ts.
 */
export function pct(exigido: number, realizado: number): number {
	if (exigido <= 0) return 0;
	if (realizado >= exigido) return 100;
	return Math.max(0, Math.min(99, Math.floor((realizado / exigido) * 100)));
}
