<script lang="ts">
	/**
	 * Registrar (ou editar) uma falta. Atalhos com os últimos dias de aula ainda
	 * sem registro, campo de data para os demais e quantas aulas do dia o aluno
	 * perdeu — por padrão, todas as daquele dia pelo horário da turma.
	 */
	import { untrack } from 'svelte';
	import { Minus, Plus, Info } from 'lucide-svelte';
	import ResponsiveSheet from '$lib/components/ui/ResponsiveSheet.svelte';
	import {
		aulasNoDia,
		formatarDataCurta,
		MENSAGEM_ERRO,
		nomeDiaSemana,
		sugestoesDeDatas,
		validarRegistro,
		type PeriodoLetivo,
		type RegistroFalta
	} from '$lib/utils/faltas';
	import type { DisciplinaVisao } from '$lib/stores/faltas.store.svelte';

	let {
		aberto,
		disciplina,
		hoje,
		periodo = null,
		registroEditado = null,
		onClose,
		onConfirmar
	}: {
		aberto: boolean;
		disciplina: DisciplinaVisao | null;
		hoje: string;
		periodo?: PeriodoLetivo | null;
		/** Presente = modo edição. */
		registroEditado?: RegistroFalta | null;
		onClose: () => void;
		onConfirmar: (dados: { data: string; aulas: number; obs: string }) => void;
	} = $props();

	let data = $state('');
	let aulas = $state(2);
	let obs = $state('');
	let erro = $state<string | null>(null);
	/** O aluno mexeu no número de aulas: trocar a data não sobrescreve mais. */
	let aulasTocadas = $state(false);

	const temHorario = $derived(!!disciplina && Object.keys(disciplina.aulasPorDia).length > 0);
	const padraoSemHorario = $derived.by(() => {
		const vals = Object.values(disciplina?.aulasPorDia ?? {});
		return vals.length ? Math.max(...vals) : 2;
	});
	const aulasDoDia = $derived(disciplina && data ? aulasNoDia(disciplina.aulasPorDia, data) : 0);
	const sugestoes = $derived(
		disciplina && !registroEditado
			? sugestoesDeDatas(disciplina.aulasPorDia, disciplina.salvos.registros, hoje, periodo)
			: []
	);
	const naoEDiaDeAula = $derived(temHorario && !!data && aulasDoDia === 0);

	// Reabre limpo a cada abertura (só abrir/trocar de disciplina ou registro
	// reinicia; salvar outra coisa enquanto aberto não apaga o que foi digitado).
	const codigoAberto = $derived(disciplina?.codigo ?? null);
	const idEditado = $derived(registroEditado?.id ?? null);
	$effect(() => {
		if (!aberto || !codigoAberto) return;
		void idEditado;
		untrack(preencher);
	});

	function preencher() {
		if (!disciplina) return;
		erro = null;
		aulasTocadas = false;
		if (registroEditado) {
			data = registroEditado.data;
			aulas = registroEditado.aulas;
			obs = registroEditado.obs ?? '';
			aulasTocadas = true;
		} else {
			data = sugestoesDeDatas(disciplina.aulasPorDia, disciplina.salvos.registros, hoje, periodo, 1)[0] ?? hoje;
			obs = '';
			aulas = aulasNoDia(disciplina.aulasPorDia, data) || padraoSemHorario;
		}
	}

	function escolherData(nova: string) {
		data = nova;
		erro = null;
		if (!aulasTocadas && disciplina) aulas = aulasNoDia(disciplina.aulasPorDia, nova) || padraoSemHorario;
	}

	function mudarAulas(delta: number) {
		aulasTocadas = true;
		aulas = Math.min(8, Math.max(1, aulas + delta));
		erro = null;
	}

	function confirmar(e?: Event) {
		e?.preventDefault();
		if (!disciplina) return;
		const motivo = validarRegistro(
			{ data, aulas },
			disciplina.salvos.registros,
			hoje,
			periodo,
			registroEditado?.id
		);
		if (motivo) {
			erro = MENSAGEM_ERRO[motivo];
			return;
		}
		onConfirmar({ data, aulas, obs });
	}
</script>

<ResponsiveSheet
	{aberto}
	{onClose}
	eyebrow={registroEditado ? 'Editar registro' : 'Nova falta'}
	titulo={registroEditado ? 'Editar falta' : 'Registrar falta'}
	subtitulo={disciplina ? `${disciplina.codigo} · ${disciplina.nome}` : undefined}
>
	{#if disciplina}
		<form id="form-falta" class="flex flex-col gap-5 px-5 pb-2" onsubmit={confirmar} novalidate>
			{#if sugestoes.length > 0}
				<fieldset>
					<legend class="mb-2 text-sm font-medium text-foreground">Últimas aulas</legend>
					<div class="flex flex-wrap gap-2">
						{#each sugestoes as s (s)}
							<button
								type="button"
								class="mg-choice min-h-11 rounded-xl px-3 text-left text-sm"
								aria-pressed={data === s}
								onclick={() => escolherData(s)}
							>
								<span class="block font-semibold text-foreground">
									{s === hoje ? 'Hoje' : formatarDataCurta(s)}
								</span>
								<span class="block text-xs text-muted-foreground">
									{nomeDiaSemana(s)} · {aulasNoDia(disciplina.aulasPorDia, s)} aulas
								</span>
							</button>
						{/each}
					</div>
				</fieldset>
			{/if}

			<div>
				<label for="falta-data" class="mb-1.5 block text-sm font-medium text-foreground">
					{sugestoes.length > 0 ? 'Ou escolha outra data' : 'Data da aula'}
				</label>
				<input
					id="falta-data"
					type="date"
					class="mg-sunken min-h-11 w-full rounded-xl px-3 text-sm text-foreground"
					value={data}
					max={hoje}
					min={periodo?.inicio}
					aria-invalid={!!erro}
					aria-describedby={erro ? 'falta-erro' : naoEDiaDeAula ? 'falta-aviso' : undefined}
					oninput={(e) => escolherData((e.currentTarget as HTMLInputElement).value)}
				/>
				{#if naoEDiaDeAula}
					<p id="falta-aviso" class="mt-1.5 flex items-start gap-1.5 text-xs text-muted-foreground">
						<Info class="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
						Pelo horário da turma, não há aula de {nomeDiaSemana(data)}. Registre só se foi uma
						reposição ou aula extra.
					</p>
				{/if}
			</div>

			<div>
				<span id="falta-aulas-label" class="mb-1.5 block text-sm font-medium text-foreground">
					Aulas perdidas nesse dia
				</span>
				<div class="flex items-center gap-3" role="group" aria-labelledby="falta-aulas-label">
					<button
						type="button"
						class="mg-icon-btn h-11 w-11"
						aria-label="Menos uma aula"
						disabled={aulas <= 1}
						onclick={() => mudarAulas(-1)}
					>
						<Minus class="h-4 w-4" />
					</button>
					<output class="min-w-10 text-center text-2xl font-bold tabular-nums text-foreground" aria-live="polite">
						{aulas}
					</output>
					<button
						type="button"
						class="mg-icon-btn h-11 w-11"
						aria-label="Mais uma aula"
						disabled={aulas >= 8}
						onclick={() => mudarAulas(1)}
					>
						<Plus class="h-4 w-4" />
					</button>
					<span class="text-xs text-muted-foreground">
						{#if aulasDoDia > 0}
							de {aulasDoDia} nesse dia. Chegou atrasado ou saiu mais cedo? Diminua.
						{:else}
							Cada horário do SIGAA conta como uma aula.
						{/if}
					</span>
				</div>
			</div>

			<div>
				<label for="falta-obs" class="mb-1.5 block text-sm font-medium text-foreground">
					Observação <span class="font-normal text-muted-foreground">(opcional)</span>
				</label>
				<input
					id="falta-obs"
					type="text"
					maxlength="140"
					class="mg-sunken min-h-11 w-full rounded-xl px-3 text-sm text-foreground"
					placeholder="Ex.: consulta médica, guardei o atestado"
					bind:value={obs}
				/>
			</div>

			{#if erro}
				<p id="falta-erro" class="text-sm font-medium text-red-700 dark:text-red-400" role="alert">{erro}</p>
			{/if}
		</form>
	{/if}

	{#snippet footer()}
		<div class="flex justify-end gap-2 border-t border-border px-5 py-4">
			<button type="button" class="mg-btn mg-btn-secondary min-h-11 px-4" onclick={onClose}>Cancelar</button>
			<button type="submit" form="form-falta" class="mg-btn mg-btn-primary min-h-11 px-4">
				{registroEditado ? 'Salvar alteração' : 'Registrar falta'}
			</button>
		</div>
	{/snippet}
</ResponsiveSheet>
