<script lang="ts">
	import { Loader2 } from 'lucide-svelte';
	import { gerarPassoAPassoTex, type ResultadoIra } from '$lib/utils/ira-simulador';
	import { carregarMathJax } from '$lib/utils/mathjax';

	interface Props {
		resultado: ResultadoIra;
	}

	let { resultado }: Props = $props();

	const blocos = $derived(gerarPassoAPassoTex(resultado));
	const titulos = ['Fórmula (Resolução CEG 0001/2020)', 'Termo a termo', 'Resultado'];

	let container = $state<HTMLDivElement | null>(null);
	let estado = $state<'carregando' | 'pronto' | 'erro'>('carregando');

	$effect(() => {
		const el = container;
		const tex = blocos;
		if (!el) return;
		let cancelado = false;
		estado = 'carregando';
		// textContent (não innerHTML): o TeX vem de códigos do histórico.
		const alvos = [...el.querySelectorAll<HTMLElement>('[data-tex]')];
		alvos.forEach((alvo, i) => (alvo.textContent = `\\[${tex[i]}\\]`));
		carregarMathJax()
			.then(async (mj) => {
				if (cancelado) return;
				mj.typesetClear?.(alvos);
				await mj.typesetPromise?.(alvos);
				if (!cancelado) estado = 'pronto';
			})
			.catch(() => {
				if (!cancelado) estado = 'erro';
			});
		return () => {
			cancelado = true;
		};
	});
</script>

<div bind:this={container} class="flex flex-col gap-4">
	{#if estado === 'carregando'}
		<div class="flex items-center gap-2 text-xs text-muted-foreground">
			<Loader2 class="h-3.5 w-3.5 animate-spin" /> Montando o cálculo…
		</div>
	{:else if estado === 'erro'}
		<p class="text-xs text-amber-800 dark:text-amber-300">
			Não deu para renderizar as fórmulas; mostrando o TeX.
		</p>
	{/if}
	{#each blocos as _, i (i)}
		<section>
			<h4 class="mb-1.5 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
				{titulos[i]}
			</h4>
			<div
				data-tex
				class="overflow-x-auto rounded-lg border border-border bg-muted/40 px-3 py-2 text-sm text-foreground
					{estado === 'erro' ? 'whitespace-pre-wrap break-all font-mono text-[11px]' : ''}
					{estado === 'carregando' ? 'invisible' : ''}"
			></div>
		</section>
	{/each}
</div>
