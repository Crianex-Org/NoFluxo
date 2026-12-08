<script lang="ts">
	import type { MateriaModel } from '$lib/types/materia';
	import { fluxogramaStore } from '$lib/stores/fluxograma.store.svelte';
	import { Loader2, Undo2, Info } from 'lucide-svelte';

	interface Props {
		materia: MateriaModel;
	}

	let { materia }: Props = $props();

	const store = fluxogramaStore;
	const ROTULO_STATUS: Record<string, string> = {
		APR: 'Aprovado',
		CUMP: 'Cumprido',
		DISP: 'Dispensado',
		REP: 'Reprovado',
		REPF: 'Reprovado por falta',
		REPMF: 'Reprovado por média e falta',
		MATR: 'Matriculado',
		TRC: 'Trancado',
		TRANC: 'Trancado',
		CANC: 'Cancelado'
	};
	const rotulo = (st: string) => ROTULO_STATUS[st] ?? st;

	/** Registro desta disciplina no fluxograma, já com a alteração manual (se houver). */
	let registro = $derived(materia ? store.getRegistroNoFluxograma(materia.codigoMateria) : null);
	let temAlteracaoManual = $derived(Boolean(registro?.isManual));
	/** Status que veio do histórico importado, quando o manual está por cima dele. */
	let statusDoHistorico = $derived(registro?.statusOriginal ?? null);

	let manualStatus = $state('');
	let manualMencao = $state('');
	let manualProfessor = $state('');
	let manualEquivalencia = $state('');
	let salvandoManual = $state(false);
	let expandirOpcoes = $state(false);

	$effect(() => {
		if (materia) {
			// O registro direto vem primeiro: é ele que o status manual altera (uma
			// equivalência cumprida não deve esconder o que o usuário acabou de marcar).
			const currentData = registro ?? store.getSubjectUserData(materia.codigoMateria);
			manualStatus = currentData?.status && ['APR', 'REP', 'MATR', 'TRC'].includes(currentData.status as string) ? currentData.status as string : '';
			manualMencao = currentData?.mencao && currentData.mencao !== '-' ? currentData.mencao as string : '';
			manualProfessor = currentData?.professor && currentData.professor !== '-' ? currentData.professor : '';
			manualEquivalencia = currentData?.codigoEquivalente || '';
		}
	});

	async function salvarManual() {
		salvandoManual = true;
		try {
			await store.registrarDisciplinaManual(materia, manualStatus || 'APR', materia.nivel || 1, {
				mencao: manualMencao || undefined,
				professor: manualProfessor || undefined,
				equivalencia: manualEquivalencia || undefined
			});
		} finally {
			salvandoManual = false;
		}
	}

	async function setQuickStatus(status: string) {
		// A menção pertence ao status anterior (ex.: MM de uma aprovação): trocar o
		// status não a carrega junto; quem quiser informa de novo nas opções.
		if (status !== manualStatus) manualMencao = '';
		manualStatus = status;
		await salvarManual();
	}

	async function removerManual() {
		salvandoManual = true;
		try {
			await store.removerDisciplinaManual(materia.codigoMateria);
			manualStatus = '';
			manualMencao = '';
			manualProfessor = '';
			manualEquivalencia = '';
		} finally {
			salvandoManual = false;
		}
	}
</script>

<div class="mt-6 rounded-xl border border-border bg-muted/50 dark:bg-black/20 p-4">
	<div class="mb-3 flex items-center justify-between">
		<h3 class="text-sm font-semibold text-foreground/90">Status da Disciplina</h3>
		{#if temAlteracaoManual}
			<button
				type="button"
				disabled={salvandoManual}
				onclick={removerManual}
				class="inline-flex min-h-8 items-center gap-1 rounded text-[11px] font-bold uppercase tracking-wider text-primary underline-offset-4 transition-colors hover:underline disabled:opacity-50 dark:text-ai"
			>
				<Undo2 class="h-3.5 w-3.5" aria-hidden="true" />
				{statusDoHistorico ? 'Reverter para o histórico' : 'Remover'}
			</button>
		{/if}
	</div>
	
	<div class="grid grid-cols-4 gap-2">
		<button 
			type="button"
			disabled={salvandoManual}
			onclick={() => setQuickStatus('APR')} 
			class="rounded-lg border {manualStatus === 'APR' ? 'border-green-500 bg-green-500/20 text-emerald-800 dark:text-green-300' : 'border-border bg-foreground/5 text-muted-foreground hover:bg-foreground/10'} py-2 text-xs font-medium transition-all disabled:opacity-50"
		>
			APR
		</button>
		<button 
			type="button"
			disabled={salvandoManual}
			onclick={() => setQuickStatus('REP')} 
			class="rounded-lg border {manualStatus === 'REP' ? 'border-red-500 bg-red-500/20 text-red-700 dark:text-red-300' : 'border-border bg-foreground/5 text-muted-foreground hover:bg-foreground/10'} py-2 text-xs font-medium transition-all disabled:opacity-50"
		>
			REP
		</button>
		<button 
			type="button"
			disabled={salvandoManual}
			onclick={() => setQuickStatus('MATR')} 
			class="rounded-lg border {manualStatus === 'MATR' ? 'border-blue-500 bg-blue-500/20 text-blue-800 dark:text-blue-300' : 'border-border bg-foreground/5 text-muted-foreground hover:bg-foreground/10'} py-2 text-xs font-medium transition-all disabled:opacity-50"
		>
			MATR
		</button>
		<button 
			type="button"
			disabled={salvandoManual}
			onclick={() => setQuickStatus('TRC')} 
			class="rounded-lg border {manualStatus === 'TRC' ? 'border-border-strong bg-muted-foreground/20 text-foreground/80 dark:border-gray-500 dark:text-gray-300' : 'border-border bg-foreground/5 text-muted-foreground hover:bg-foreground/10'} py-2 text-xs font-medium transition-all disabled:opacity-50"
		>
			TRC
		</button>
	</div>

	<p
		class="mt-3 flex items-start gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs leading-relaxed text-amber-900 dark:text-amber-100/90"
		role="status"
	>
		<Info class="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
		{#if statusDoHistorico}
			<span>
				Você alterou este status à mão. No seu histórico importado ele consta como
				<strong>{rotulo(statusDoHistorico)}</strong>. O fluxograma usa o que você marcou até você reverter.
			</span>
		{:else}
			<span>
				Escolher um status aqui vale no lugar do que veio do seu histórico importado, só dentro do
				NoFluxo. Dá para reverter depois.
			</span>
		{/if}
	</p>

	{#if manualStatus}
		<div class="mt-4 border-t border-border pt-3">
			<button 
				type="button"
				onclick={() => expandirOpcoes = !expandirOpcoes}
				class="mt-2 flex w-full items-center justify-center rounded-lg border border-primary/20 bg-primary/10 px-3 py-2 text-xs font-semibold text-accent-foreground dark:text-purple-300 transition-all hover:bg-primary/20 hover:text-accent-foreground dark:hover:text-purple-200"
			>
				{expandirOpcoes ? 'Ocultar opções avançadas' : '+ Menção, Professor ou Equivalência'}
			</button>
			
			{#if expandirOpcoes}
				<div class="mt-3 space-y-3">
					<div class="grid grid-cols-2 gap-3">
						<div>
							<label for="manual-mencao" class="mb-1 block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Menção</label>
							<select id="manual-mencao" bind:value={manualMencao} class="w-full rounded-md border border-border-strong bg-foreground/5 px-2 py-1.5 text-sm text-foreground focus:border-ring focus:outline-none">
								<option value="">-</option>
								<option value="SS">SS</option>
								<option value="MS">MS</option>
								<option value="MM">MM</option>
								<option value="MI">MI</option>
								<option value="II">II</option>
								<option value="SR">SR</option>
							</select>
						</div>
						<div>
							<label for="manual-equivalencia" class="mb-1 block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Equivalência</label>
							<input id="manual-equivalencia" type="text" bind:value={manualEquivalencia} placeholder="Ex: FGA0168" class="w-full rounded-md border border-border-strong bg-foreground/5 px-2 py-1.5 text-sm text-foreground placeholder:text-muted-foreground dark:placeholder:text-foreground/30 focus:border-ring focus:outline-none" />
						</div>
					</div>
					<div>
						<label for="manual-professor" class="mb-1 block text-[10px] font-bold uppercase tracking-wider text-muted-foreground">Professor</label>
						<input id="manual-professor" type="text" bind:value={manualProfessor} placeholder="Nome do professor" class="w-full rounded-md border border-border-strong bg-foreground/5 px-2 py-1.5 text-sm text-foreground placeholder:text-muted-foreground dark:placeholder:text-foreground/30 focus:border-ring focus:outline-none" />
					</div>
					<button type="button" disabled={salvandoManual} onclick={salvarManual} class="w-full rounded-lg bg-primary px-4 py-2 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90 dark:bg-purple-600 dark:hover:bg-purple-500 disabled:opacity-50">
						{#if salvandoManual}<Loader2 class="inline h-3 w-3 animate-spin" />{:else}Salvar Opções{/if}
					</button>
				</div>
			{/if}
		</div>
	{/if}
</div>
