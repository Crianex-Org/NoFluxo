/**
 * Quanto a grade aberta acrescentaria em cada natureza, em horas — a projeção que
 * o painel "Situação" mostra por cima do que o histórico já tem.
 */
import type { NaturezaCH } from '$lib/services/situacao-academica.service';
import { HORAS_POR_CREDITO } from '$lib/stores/unidade-carga.store.svelte';

export function horasDaGradePorNatureza(
	materias: ReadonlyArray<{ creditos: number; natureza: NaturezaCH }>
): Record<NaturezaCH, number> {
	const horas: Record<NaturezaCH, number> = { obrigatoria: 0, optativa: 0, modulo_livre: 0 };
	for (const m of materias) horas[m.natureza] += m.creditos * HORAS_POR_CREDITO;
	return horas;
}
