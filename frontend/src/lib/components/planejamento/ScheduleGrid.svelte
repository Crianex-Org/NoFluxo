<script lang="ts">
	import { flip } from 'svelte/animate';
	import DarcyTrabalhando from '$lib/components/chat/DarcyTrabalhando.svelte';
	import { cubicInOut } from 'svelte/easing';
	import { balancar, entrarSorteado, semMovimento } from '$lib/utils/grade-motion';
	import { darcyStore } from '$lib/stores/darcy.store.svelte';
	import { embaralhoStore } from '$lib/stores/embaralho.store.svelte';
	import { gradeStore } from '$lib/stores/grade.store.svelte';
	import { DIAS_SEMANA, SLOTS_DIA, bitIndex, agruparBlocosDia } from '$lib/utils/horario-slots';
	import { CalendarClock, ChevronRight, ChevronsUpDown } from 'lucide-svelte';

	/**
	 * A semana da grade ativa. `grade` é a visão semanal do desktop (dias em
	 * colunas, módulos SIGAA em linhas); `agenda` é a lista por dia do celular,
	 * onde seis colunas em 360px ficariam ilegíveis. Quem escolhe é a view — ela já
	 * sabe se está no layout compacto. Clicar num bloco abre os detalhes da matéria.
	 */
	let {
		onBlocoClick,
		modo = 'grade'
	}: { onBlocoClick: (codigo: string) => void; modo?: 'grade' | 'agenda' } = $props();

	let mostrarTudo = $state(false);

	const DIA_LONGO: Record<string, string> = {
		'2': 'Segunda',
		'3': 'Terça',
		'4': 'Quarta',
		'5': 'Quinta',
		'6': 'Sexta',
		'7': 'Sábado'
	};

	// Para cada dia, os blocos contínuos (módulos consecutivos da mesma matéria).
	const gridPorDia = $derived.by(() =>
		DIAS_SEMANA.map((dia) => {
			const codigos = SLOTS_DIA.map((slot) =>
				gradeStore.ocupacao.get(bitIndex(dia.cod, slot.offset))
			);
			return { dia, blocos: agruparBlocosDia(codigos) };
		})
	);

	const temAlgo = $derived(gradeStore.ocupacao.size > 0);

	// Turnos sem aula somem (a menos que o aluno peça a semana inteira): com os 16
	// módulos sempre à mostra, a grade de quem só estuda de manhã vira dois terços
	// de linhas vazias.
	const turnosUsados = $derived.by(() => {
		const usados = new Set<'M' | 'T' | 'N'>();
		for (const coluna of gridPorDia) {
			for (const bloco of coluna.blocos) {
				for (let i = bloco.offsetStart; i < bloco.offsetStart + bloco.span; i++) {
					usados.add(SLOTS_DIA[i].turno);
				}
			}
		}
		return usados;
	});

	const slotsVisiveis = $derived.by(() => {
		const todos = SLOTS_DIA.map((slot, i) => ({ slot, orig: i }));
		if (mostrarTudo || !temAlgo) return todos;
		return todos.filter(({ slot }) => turnosUsados.has(slot.turno));
	});

	/** offset global → linha visível (índice em slotsVisiveis). */
	const linhaVisivel = $derived.by(() => {
		const m = new Map<number, number>();
		slotsVisiveis.forEach(({ orig }, vis) => m.set(orig, vis));
		return m;
	});

	// Segunda a sexta sempre; sábado só quando tem aula (ou com a semana inteira).
	const diasVisiveis = $derived(
		DIAS_SEMANA.filter(
			(dia) =>
				dia.cod !== '7' ||
				mostrarTudo ||
				gridPorDia.some((c) => c.dia.cod === '7' && c.blocos.length > 0)
		)
	);

	const colunaVisivel = $derived.by(() => {
		const m = new Map<string, number>();
		diasVisiveis.forEach((dia, vis) => m.set(dia.cod, vis));
		return m;
	});

	/**
	 * Blocos da visão semanal numa lista só: assim o bloco que muda de dia ou de
	 * horário é o mesmo elemento e desliza até o lugar novo em vez de piscar.
	 */
	const blocosNaGrade = $derived.by(() => {
		const vezes = new Map<string, number>();
		return gridPorDia.flatMap((coluna) => {
			const di = colunaVisivel.get(coluna.dia.cod);
			return coluna.blocos.flatMap((bloco) => {
				const linha = linhaVisivel.get(bloco.offsetStart);
				if (di === undefined || linha === undefined) return [];
				const n = vezes.get(bloco.codigo) ?? 0;
				vezes.set(bloco.codigo, n + 1);
				return [{ chave: `${bloco.codigo}-${n}`, bloco, di, linha }];
			});
		});
	});

	/** Enquanto a Darcy responde ou a grade é montada, os blocos desfocam e o mascote aparece. */
	const pensando = $derived(embaralhoStore.ativo || darcyStore.carregando);

	const haOculto = $derived(temAlgo && slotsVisiveis.length < SLOTS_DIA.length);

	/** Agenda: só os dias que têm aula, na ordem da semana. */
	const agendaPorDia = $derived(gridPorDia.filter((c) => c.blocos.length > 0));

	function aulas(n: number): string {
		return n === 1 ? '1 aula' : `${n} aulas`;
	}
	function faixaHoraria(offsetStart: number, span: number): string {
		return `${SLOTS_DIA[offsetStart].inicio} – ${SLOTS_DIA[offsetStart + span - 1].fim}`;
	}
	function faixaModulos(offsetStart: number, span: number): string {
		const ini = SLOTS_DIA[offsetStart].label;
		const fim = SLOTS_DIA[offsetStart + span - 1].label;
		return ini === fim ? ini : `${ini}–${fim}`;
	}
	function nomeMateria(codigo: string): string {
		return gradeStore.pool.find((m) => m.codigo === codigo)?.nome ?? codigo;
	}
	function hoverClasses(codigo: string): string {
		const h = gradeStore.hoverCodigo;
		if (!h) return '';
		return h === codigo ? 'ring-2 ring-foreground/40' : 'opacity-35';
	}
</script>

{#if !temAlgo}
	<div class="mg-sunken flex flex-col items-center gap-2 rounded-xl px-4 py-12 text-center">
		<CalendarClock class="text-muted-foreground h-5 w-5" />
		<p class="text-foreground/80 text-sm font-medium">Sua semana aparece aqui</p>
		<p class="text-muted-foreground max-w-xs text-xs">
			Use “Montar grade” para a gente encaixar tudo sem conflito, ou adicione matérias e escolha as
			turmas manualmente.
		</p>
	</div>
{:else if modo === 'grade'}
	<div class="relative isolate">
		<div class="mg-sunken overflow-x-auto rounded-xl">
			<div
				class="grid min-w-[34rem]"
				style="grid-template-columns: 3.4rem repeat({diasVisiveis.length}, minmax(0, 1fr)); grid-template-rows: 2.75rem repeat({slotsVisiveis.length}, minmax(2.15rem, auto));"
			>
				<div
					class="border-border text-muted-foreground flex items-center justify-center border-b text-[10px] tracking-wide uppercase"
					style="grid-column: 1; grid-row: 1;"
				>
					Horário
				</div>
				{#each diasVisiveis as dia, di (dia.cod)}
					{@const n = gridPorDia.find((c) => c.dia.cod === dia.cod)?.blocos.length ?? 0}
					<div
						class="border-border flex flex-col items-center justify-center gap-0.5 border-b border-l"
						style="grid-column: {di + 2}; grid-row: 1;"
					>
						<span class="text-foreground/85 text-[11px] font-semibold tracking-wide uppercase"
							>{dia.label}</span
						>
						<span class="text-muted-foreground text-[10px]">{n > 0 ? aulas(n) : 'livre'}</span>
					</div>
				{/each}

				{#each slotsVisiveis as { slot }, vi (slot.label)}
					<div
						class="flex flex-col items-center justify-start pt-1.5 text-center {slot.modulo === 1 &&
						vi > 0
							? 'border-border border-t'
							: ''}"
						style="grid-column: 1; grid-row: {vi + 2};"
					>
						<span class="text-foreground/70 text-[10px] font-semibold tabular-nums"
							>{slot.inicio}</span
						>
						<span class="text-muted-foreground font-mono text-[9px]">{slot.label}</span>
					</div>
					{#each diasVisiveis as dia, di (dia.cod)}
						<div
							class="border-border/70 border-l {slot.modulo === 1 && vi > 0
								? 'border-t-border border-t'
								: ''}"
							style="grid-column: {di + 2}; grid-row: {vi + 2};"
						></div>
					{/each}
				{/each}

				{#each blocosNaGrade as { chave, bloco, di, linha } (chave)}
					{@const cor = gradeStore.corDaMateria(bloco.codigo)}
					<button
						type="button"
						animate:flip={{ duration: semMovimento() ? 0 : 700, easing: cubicInOut }}
						use:entrarSorteado
						use:balancar
						onclick={() => onBlocoClick(bloco.codigo)}
						onmouseenter={() => gradeStore.setHover(bloco.codigo)}
						onmouseleave={() => gradeStore.setHover(null)}
						title="{bloco.codigo} · {nomeMateria(bloco.codigo)} · {faixaHoraria(
							bloco.offsetStart,
							bloco.span
						)}"
						class="z-10 m-1 flex min-w-0 touch-manipulation flex-col items-start overflow-hidden rounded-lg border p-1.5 text-left {cor.cell} {cor.text} {hoverClasses(
							bloco.codigo
						)}"
						style="grid-column: {di + 2}; grid-row: {linha + 2} / span {bloco.span}; --atraso: {(di *
							3 +
							linha) %
							7};"
						class:bloco-pensando={pensando}
					>
						<span class="font-mono text-[11px] leading-tight font-bold">{bloco.codigo}</span>
						<span class="mt-0.5 w-full truncate text-[10px] leading-tight opacity-80"
							>{nomeMateria(bloco.codigo)}</span
						>
						{#if bloco.span > 1}
							<span class="mt-auto pt-0.5 text-[9px] tabular-nums opacity-70"
								>{faixaHoraria(bloco.offsetStart, bloco.span)}</span
							>
						{/if}
					</button>
				{/each}
			</div>
		</div>
		<DarcyTrabalhando ativo={pensando} />
	</div>
	{#if haOculto || mostrarTudo}
		<button
			type="button"
			onclick={() => (mostrarTudo = !mostrarTudo)}
			class="text-muted-foreground hover:bg-foreground/5 hover:text-foreground/80 mt-2 inline-flex touch-manipulation items-center gap-1 rounded-full px-2 py-1 text-[11px] transition-colors"
		>
			<ChevronsUpDown class="h-3 w-3" />
			{mostrarTudo ? 'Só os turnos com aula' : 'Ver todos os horários'}
		</button>
	{/if}
{:else}
	<div class="relative isolate">
		<div class="space-y-5">
			{#each agendaPorDia as coluna, ci (coluna.dia.cod)}
				<section>
					<div class="mb-2 flex items-center justify-between px-0.5">
						<p class="text-foreground/70 text-[11px] font-semibold tracking-[0.12em] uppercase">
							{DIA_LONGO[coluna.dia.cod]}
						</p>
						<span class="text-muted-foreground text-[11px]">{aulas(coluna.blocos.length)}</span>
					</div>
					<ul class="space-y-2">
						{#each coluna.blocos as bloco, bi (bloco.codigo + '-' + bloco.offsetStart)}
							{@const cor = gradeStore.corDaMateria(bloco.codigo)}
							<li use:entrarSorteado>
								<button
									type="button"
									onclick={() => onBlocoClick(bloco.codigo)}
									class="mg-panel relative grid min-h-16 w-full touch-manipulation grid-cols-[3.25rem_minmax(0,1fr)_auto_auto] items-center gap-2.5 overflow-hidden rounded-xl py-2.5 pr-3 pl-4 text-left"
									style="--atraso: {(ci * 3 + bi) % 7};"
									class:bloco-pensando={pensando}
								>
									<span class="absolute inset-y-3 left-0 w-[3px] rounded-r {cor.dot}"></span>
									<span class="text-foreground text-[13px] font-semibold tabular-nums"
										>{SLOTS_DIA[bloco.offsetStart].inicio}</span
									>
									<span class="min-w-0">
										<span class="text-foreground block font-mono text-xs font-bold"
											>{bloco.codigo}</span
										>
										<span class="text-muted-foreground mt-0.5 block truncate text-[11px]"
											>{nomeMateria(bloco.codigo)}</span
										>
									</span>
									<span class="text-muted-foreground font-mono text-[10px]"
										>{faixaModulos(bloco.offsetStart, bloco.span)}</span
									>
									<ChevronRight class="text-muted-foreground/70 h-4 w-4" />
								</button>
							</li>
						{/each}
					</ul>
				</section>
			{/each}
		</div>
		<DarcyTrabalhando ativo={pensando} />
	</div>
{/if}

<style>
	/* `translate` e `scale` próprios: não brigam com o `transform` do flip e do hover. */
	button[style*='--atraso'] {
		transition:
			filter 0.6s ease,
			opacity 0.6s ease;
	}
	.bloco-pensando {
		filter: blur(2.5px) saturate(1.3);
		opacity: 0.75;
		pointer-events: none;
		animation: flutuar 2.4s ease-in-out infinite;
		animation-delay: calc(var(--atraso) * -0.34s);
	}
	@keyframes flutuar {
		0%,
		100% {
			translate: 0 -3px;
			scale: 0.98;
		}
		50% {
			translate: 0 3px;
			scale: 1.01;
		}
	}
	@media (prefers-reduced-motion: reduce) {
		.bloco-pensando {
			animation: none;
			filter: none;
		}
	}
	:global(.a11y-reduced-motion) .bloco-pensando {
		animation: none;
		filter: none;
	}
</style>
