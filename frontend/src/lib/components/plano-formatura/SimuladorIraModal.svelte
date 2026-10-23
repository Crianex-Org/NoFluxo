<script lang="ts">
	import { X, RotateCcw, Sigma, ChevronDown, AlertTriangle } from 'lucide-svelte';
	import { portal } from '$lib/actions/portal';
	import { calcularIra, formatarNumeroIra, MENCOES_IRA, type MencaoIra } from '$lib/utils/ira-simulador';
	import {
		mencaoEfetiva,
		registrosSimulados,
		temEscolhaAplicavel,
		type EscolhasIra,
		type GrupoSimulacao
	} from '$lib/utils/ira-simulacao';
	import { formatarIraParaExibicao } from '$lib/utils/ira';
	import CalculoIraTex from './CalculoIraTex.svelte';

	interface Props {
		open: boolean;
		onclose: () => void;
		grupos: GrupoSimulacao[];
		escolhas: EscolhasIra;
		primeiroPeriodo: string | null;
		iraOficial: number | null;
		iraTexto?: string | null;
		/** Upload antigo: histórico sem as reprovações superadas. */
		aproximado: boolean;
	}

	let {
		open,
		onclose,
		grupos,
		escolhas = $bindable(),
		primeiroPeriodo,
		iraOficial,
		iraTexto = null,
		aproximado
	}: Props = $props();

	let mostrarCalculo = $state(false);

	const recalculado = $derived(calcularIra(registrosSimulados(grupos, {}), { primeiroPeriodo }));
	const simulado = $derived(calcularIra(registrosSimulados(grupos, escolhas), { primeiroPeriodo }));
	const alterou = $derived(temEscolhaAplicavel(grupos, escolhas));

	const ROTULO_GRUPO: Record<GrupoSimulacao['tipo'], string> = {
		historico: 'Cursado',
		em_curso: 'Em curso',
		plano: 'Plano'
	};

	function escolher(chave: string, valor: string) {
		escolhas = { ...escolhas, [chave]: valor as MencaoIra | '' };
	}

	function aplicarAoGrupo(grupo: GrupoSimulacao, valor: string) {
		if (!valor) return;
		const novo = { ...escolhas };
		for (const l of grupo.linhas) novo[l.chave] = valor === '-' ? '' : (valor as MencaoIra);
		escolhas = novo;
	}

	function restaurar() {
		escolhas = {};
	}

	$effect(() => {
		if (open) {
			const prev = document.body.style.overflow;
			document.body.style.overflow = 'hidden';
			return () => {
				document.body.style.overflow = prev;
				mostrarCalculo = false;
			};
		}
	});

	function handleKeydown(e: KeyboardEvent) {
		if (open && e.key === 'Escape') onclose();
	}
</script>

<svelte:window onkeydown={handleKeydown} />

{#if open}
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<div
		use:portal
		class="fixed inset-0 z-[5500] flex items-center justify-center overflow-hidden bg-black/60 p-4 backdrop-blur-sm"
		role="presentation"
		onclick={(e) => e.target === e.currentTarget && onclose()}
	>
		<div class="ira-modal-box" role="dialog" aria-modal="true" aria-label="Simulador de IRA">
			<div class="ira-modal-header">
				<div>
					<h2 class="text-base font-bold text-foreground sm:text-lg">Simulador de IRA</h2>
					<p class="text-[11px] text-muted-foreground">
						Escolha as menções e veja como o IRA fica. Nada aqui altera seu histórico.
					</p>
				</div>
				<button
					type="button"
					onclick={onclose}
					class="rounded-lg p-2 text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground"
					aria-label="Fechar"
				>
					<X class="h-5 w-5" />
				</button>
			</div>

			<div class="ira-modal-scroll">
				<!-- Resumo -->
				<div class="grid grid-cols-3 gap-2">
					<div class="rounded-xl border border-border bg-muted/50 px-3 py-2.5">
						<p class="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">IRA oficial</p>
						<p class="mt-0.5 text-lg font-bold tabular-nums text-foreground/85">
							{formatarIraParaExibicao(iraOficial, iraTexto) || '—'}
						</p>
						<p class="text-[10px] text-muted-foreground">do histórico</p>
					</div>
					<div class="rounded-xl border border-border bg-muted/50 px-3 py-2.5">
						<p class="text-[10px] font-medium uppercase tracking-wider text-muted-foreground">Recalculado</p>
						<p class="mt-0.5 text-lg font-bold tabular-nums text-foreground/85">
							{recalculado ? formatarNumeroIra(recalculado.ira) : '—'}
						</p>
						<p class="text-[10px] text-muted-foreground">pela fórmula</p>
					</div>
					<div class="rounded-xl border border-blue-500/30 bg-blue-600/10 px-3 py-2.5">
						<p class="text-[10px] font-medium uppercase tracking-wider text-blue-800 dark:text-blue-300">Simulado</p>
						<p class="mt-0.5 text-lg font-bold tabular-nums text-blue-900 dark:text-blue-100">
							{simulado ? formatarNumeroIra(simulado.ira) : '—'}
						</p>
						<p class="text-[10px] text-blue-800/80 dark:text-blue-300/70">com suas escolhas</p>
					</div>
				</div>

				{#if aproximado}
					<div class="mt-3 flex gap-2 rounded-lg border border-amber-500/25 bg-amber-600/10 px-3 py-2 text-[11px] leading-relaxed text-amber-900 dark:text-amber-200/90">
						<AlertTriangle class="mt-0.5 h-3.5 w-3.5 shrink-0" />
						<span>
							Seu histórico foi enviado antes do simulador e não guarda as reprovações já superadas,
							então o valor recalculado pode divergir do oficial. Reenvie o histórico para ficar exato.
						</span>
					</div>
				{/if}

				<div class="mt-3 flex flex-wrap items-center gap-2">
					<button
						type="button"
						onclick={() => (mostrarCalculo = !mostrarCalculo)}
						disabled={!simulado}
						class="flex items-center gap-1.5 rounded-lg border border-blue-500/40 bg-blue-600/10 px-3 py-1.5 text-xs font-semibold text-blue-800 transition-colors hover:bg-blue-600/20 disabled:opacity-40 dark:text-blue-200"
						aria-expanded={mostrarCalculo}
					>
						<Sigma class="h-3.5 w-3.5" />
						{mostrarCalculo ? 'Esconder o passo a passo' : 'Ver passo a passo do cálculo'}
					</button>
					<button
						type="button"
						onclick={restaurar}
						disabled={!alterou}
						class="flex items-center gap-1.5 rounded-lg border border-border bg-foreground/5 px-3 py-1.5 text-xs font-medium text-muted-foreground transition-colors hover:bg-foreground/10 hover:text-foreground disabled:opacity-40"
					>
						<RotateCcw class="h-3.5 w-3.5" />
						Restaurar
					</button>
				</div>

				{#if mostrarCalculo && simulado}
					<div class="mt-3">
						<CalculoIraTex resultado={simulado} />
					</div>
				{/if}

				<!-- Menções por período -->
				<div class="mt-4 flex flex-col gap-3">
					{#each grupos as grupo (grupo.tipo + grupo.periodo)}
						<details class="group rounded-xl border border-border" open={grupo.tipo !== 'historico'}>
							<summary class="flex cursor-pointer list-none items-center justify-between gap-2 px-3 py-2">
								<span class="flex items-center gap-2">
									<ChevronDown class="h-3.5 w-3.5 -rotate-90 text-muted-foreground transition-transform group-open:rotate-0" />
									<span class="text-sm font-semibold text-foreground">{grupo.periodo}</span>
									<span class="rounded-full bg-muted px-2 py-0.5 text-[10px] font-medium text-muted-foreground">
										{ROTULO_GRUPO[grupo.tipo]}
									</span>
								</span>
								<select
									class="ira-select"
									aria-label="Aplicar menção a todas de {grupo.periodo}"
									onchange={(e) => {
										aplicarAoGrupo(grupo, e.currentTarget.value);
										e.currentTarget.value = '';
									}}
									onclick={(e) => e.stopPropagation()}
								>
									<option value="">Todas…</option>
									{#each MENCOES_IRA as m (m)}
										<option value={m}>{m}</option>
									{/each}
									<option value="-">—</option>
								</select>
							</summary>
							<ul class="divide-y divide-border border-t border-border">
								{#each grupo.linhas as linha (linha.chave)}
									{@const efetiva = mencaoEfetiva(linha, escolhas)}
									<li
										class="flex items-center gap-2 px-3 py-1.5 text-xs
											{linha.chave in escolhas ? 'bg-blue-600/5' : ''}"
									>
										<span class="w-20 shrink-0 font-mono text-[11px] text-muted-foreground">{linha.codigo}</span>
										<span class="min-w-0 flex-1 truncate text-foreground/85" title={linha.nome}>{linha.nome}</span>
										<span class="shrink-0 tabular-nums text-muted-foreground">{linha.creditos} cr</span>
										{#if linha.mencaoOriginal && linha.chave in escolhas}
											<span class="shrink-0 text-[10px] text-muted-foreground line-through">{linha.mencaoOriginal}</span>
										{/if}
										<select
											class="ira-select"
											aria-label="Menção em {linha.codigo}"
											value={efetiva ?? ''}
											onchange={(e) => escolher(linha.chave, e.currentTarget.value)}
										>
											<option value="">—</option>
											{#each MENCOES_IRA as m (m)}
												<option value={m}>{m}</option>
											{/each}
										</select>
									</li>
								{/each}
							</ul>
						</details>
					{/each}
				</div>

				<p class="mt-4 text-[10px] leading-relaxed text-muted-foreground">
					IRA = Σ(E·Cr·Se) / Σ(Cr·Se), com SS=5 … SR=0 e Se (semestre cursado) limitado a 6 —
					Resolução CEG 0001/2020. Como no SIGAA, reprovação por falta (REPF), trancamentos e
					aproveitamentos não entram. "—" deixa a disciplina fora do cálculo.
				</p>
			</div>
		</div>
	</div>
{/if}

<style>
	.ira-modal-box {
		position: relative;
		display: flex;
		min-height: 0;
		width: 100%;
		max-width: 44rem;
		max-height: min(92vh, calc(100dvh - 2rem));
		flex-direction: column;
		overflow: hidden;
		border-radius: 0.75rem;
		border: 1px solid hsl(var(--border));
		background: hsl(var(--card));
		box-shadow: var(--nf-shadow-card-lg);
	}
	:global(.dark) .ira-modal-box {
		border-color: rgba(255, 255, 255, 0.1);
		background: rgba(17, 24, 39, 0.97);
		box-shadow: 0 25px 50px -12px rgba(0, 0, 0, 0.5);
	}
	.ira-modal-header {
		flex-shrink: 0;
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 0.75rem;
		border-bottom: 1px solid hsl(var(--border));
		padding: 0.75rem 1rem;
	}
	.ira-modal-scroll {
		flex: 1;
		min-height: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
		padding: 1rem;
	}
	@media (min-width: 640px) {
		.ira-modal-header {
			padding: 1rem 1.5rem;
		}
		.ira-modal-scroll {
			padding: 1rem 1.5rem 1.5rem;
		}
	}
	.ira-select {
		flex-shrink: 0;
		border-radius: 0.375rem;
		border: 1px solid hsl(var(--border));
		background: hsl(var(--background));
		padding: 0.125rem 0.25rem;
		font-size: 0.75rem;
		font-weight: 600;
		color: hsl(var(--foreground));
	}
</style>
