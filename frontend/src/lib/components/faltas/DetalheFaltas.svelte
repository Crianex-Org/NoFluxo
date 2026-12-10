<script lang="ts">
	/**
	 * Detalhe de uma disciplina: situação em uma frase, barra até o limite,
	 * presença e projeção pelo calendário, gráfico, histórico editável e o
	 * horário usado no cálculo (com troca de turma / código manual).
	 */
	import { AlertTriangle, CheckCircle2, Pencil, Plus, Trash2, Clock } from 'lucide-svelte';
	import type { DisciplinaVisao } from '$lib/stores/faltas.store.svelte';
	import { horarioLegivel } from '$lib/utils/sigaa';
	import {
		formatarData,
		formatarDataCurta,
		horarioValido,
		inicioPorDiaDoHorario,
		diaSigaaDe,
		mensagemSituacao,
		nomeDiaSemana,
		proximaAula,
		serieAcumulada,
		type PeriodoLetivo,
		type RegistroFalta
	} from '$lib/utils/faltas';
	import GraficoFaltas from './GraficoFaltas.svelte';
	import { BARRA_NIVEL, CAIXA_NIVEL, ICONE_COR_NIVEL } from './nivel';

	let {
		disciplina,
		hoje,
		periodo = null,
		onRegistrar,
		onEditar,
		onExcluir,
		onEscolherTurma,
		onHorarioManual
	}: {
		disciplina: DisciplinaVisao;
		hoje: string;
		periodo?: PeriodoLetivo | null;
		onRegistrar: () => void;
		onEditar: (r: RegistroFalta) => void;
		onExcluir: (r: RegistroFalta) => void;
		onEscolherTurma: (id: number | null) => void;
		onHorarioManual: (codigo: string | null) => void;
	} = $props();

	const s = $derived(disciplina.situacao);
	const msg = $derived(mensagemSituacao(s));
	const pct = $derived(s.limite > 0 ? Math.floor(s.usoDoLimite * 100) : 0);
	const serie = $derived(serieAcumulada(disciplina.salvos.registros));
	const registrosRecentes = $derived([...disciplina.salvos.registros].reverse());
	const proxima = $derived(proximaAula(disciplina.aulasPorDia, hoje, periodo));
	const horaProxima = $derived.by(() => {
		if (!proxima || !disciplina.horario) return null;
		const dia = diaSigaaDe(proxima);
		return dia ? (inicioPorDiaDoHorario(disciplina.horario)[dia] ?? null) : null;
	});

	const projecaoPassa = $derived(s.projecaoFinal != null && s.projecaoFinal > s.limite);

	let horarioDigitado = $state('');
	let erroHorario = $state<string | null>(null);
	// Deriveds primitivos: registrar uma falta recria o objeto da disciplina, mas
	// não pode apagar o que o aluno está digitando no campo de horário.
	const codigoAtual = $derived(disciplina.codigo);
	const manualSalvo = $derived(disciplina.salvos.horarioManual ?? '');
	$effect(() => {
		void codigoAtual;
		horarioDigitado = manualSalvo;
		erroHorario = null;
	});

	function salvarHorarioManual(e: Event) {
		e.preventDefault();
		const v = horarioDigitado.trim().toUpperCase();
		if (!v) {
			onHorarioManual(null);
			return;
		}
		if (!horarioValido(v)) {
			erroHorario = 'Use o código do SIGAA, como 24M12 ou 35T34 6N12.';
			return;
		}
		erroHorario = null;
		onHorarioManual(v);
	}

	const ORIGEM: Record<NonNullable<DisciplinaVisao['origemHorario']>, string> = {
		'turma-real': 'turma da sua matrícula no histórico',
		'turma-escolhida': 'turma escolhida por você',
		manual: 'horário digitado por você'
	};

	function porcento(v: number): string {
		return `${Math.floor(v * 1000) / 10}`.replace('.', ',') + '%';
	}
</script>

<section class="flex flex-col gap-4" aria-labelledby="detalhe-titulo">
	<header class="mg-panel rounded-2xl p-4">
		<span class="mg-eyebrow">{disciplina.codigo} · {disciplina.cargaHoraria}h · {disciplina.creditos} créditos</span>
		<h2 id="detalhe-titulo" class="text-lg leading-tight font-bold text-foreground">{disciplina.nome}</h2>
		<p class="mt-1 text-xs text-muted-foreground">
			{#if disciplina.turmaEfetiva}Turma {disciplina.turmaEfetiva.turma} ·{/if}
			{disciplina.horario ? horarioLegivel(disciplina.horario) : 'Horário não definido'}
			{#if disciplina.turmaEfetiva?.docente}· {disciplina.turmaEfetiva.docente}{/if}
		</p>

		<div class="mt-4 rounded-xl border p-3 {CAIXA_NIVEL[s.nivel]}" role="status">
			<div class="flex items-start gap-2.5">
				{#if s.nivel === 'ok'}
					<CheckCircle2 class="mt-0.5 h-5 w-5 shrink-0 {ICONE_COR_NIVEL[s.nivel]}" aria-hidden="true" />
				{:else}
					<AlertTriangle class="mt-0.5 h-5 w-5 shrink-0 {ICONE_COR_NIVEL[s.nivel]}" aria-hidden="true" />
				{/if}
				<div>
					<p class="text-sm font-semibold text-foreground">{msg.titulo}</p>
					<p class="mt-0.5 text-xs text-muted-foreground">{msg.detalhe}</p>
				</div>
			</div>
		</div>

		<div class="mt-4">
			<div
				class="h-3 overflow-hidden rounded-full bg-muted"
				role="progressbar"
				aria-valuemin={0}
				aria-valuemax={Math.max(1, s.limite)}
				aria-valuenow={Math.min(s.faltas, Math.max(1, s.limite))}
				aria-valuetext="{s.faltas} de {s.limite} faltas"
				aria-label="Faltas usadas do limite"
			>
				<div class="h-full rounded-full transition-[width] duration-300 {BARRA_NIVEL[s.nivel]}" style="width: {Math.min(100, pct)}%"></div>
			</div>
			<div class="mt-1.5 flex justify-between text-xs text-muted-foreground">
				<span>Limite usado: <b class="text-foreground">{pct}%</b></span>
				<span><b class="text-foreground">{s.faltas}/{s.limite}</b> faltas</span>
			</div>
		</div>

		<button type="button" class="mg-btn mg-btn-primary mt-4 min-h-11 w-full gap-1.5" onclick={onRegistrar}>
			<Plus class="h-4 w-4" /> Registrar falta
		</button>
	</header>

	<dl class="grid grid-cols-2 gap-3">
		<div class="mg-panel rounded-2xl p-3">
			<dt class="text-xs text-muted-foreground">Presença até hoje</dt>
			<dd class="mt-1 text-lg font-bold tabular-nums text-foreground">
				{s.presenca != null ? porcento(s.presenca) : '—'}
			</dd>
			{#if s.aulasDadas != null}
				<dd class="text-[11px] text-muted-foreground">{s.aulasDadas} aulas dadas · mínimo 75%</dd>
			{/if}
		</div>
		<div class="mg-panel rounded-2xl p-3">
			<dt class="text-xs text-muted-foreground">Próxima aula</dt>
			<dd class="mt-1 text-lg font-bold text-foreground">
				{proxima ? `${nomeDiaSemana(proxima).slice(0, 3)}, ${formatarDataCurta(proxima)}` : '—'}
			</dd>
			{#if horaProxima}<dd class="text-[11px] text-muted-foreground">às {horaProxima}</dd>{/if}
		</div>
		<div class="mg-panel col-span-2 rounded-2xl p-3">
			<dt class="text-xs text-muted-foreground">No ritmo atual</dt>
			{#if s.projecaoFinal != null}
				<dd class="mt-1 text-sm font-semibold {projecaoPassa ? 'text-red-700 dark:text-red-400' : 'text-foreground'}">
					{#if projecaoPassa}
						<AlertTriangle class="mr-1 inline h-4 w-4 align-[-3px]" aria-hidden="true" />
					{/if}
					Você terminaria o semestre com cerca de {s.projecaoFinal} faltas
					{projecaoPassa ? `— acima do limite de ${s.limite}.` : `(limite: ${s.limite}).`}
				</dd>
				<dd class="text-[11px] text-muted-foreground">
					Estimativa pelo calendário acadêmico; feriados não entram na conta.
				</dd>
			{:else}
				<dd class="mt-1 text-sm text-muted-foreground">
					{#if !disciplina.horario}
						Defina o horário da turma para estimar.
					{:else if !periodo}
						Sem calendário do período para estimar.
					{:else}
						A estimativa aparece depois das primeiras semanas de aula.
					{/if}
				</dd>
			{/if}
		</div>
	</dl>

	<div class="mg-panel rounded-2xl p-4">
		<GraficoFaltas {serie} limite={s.limite} {periodo} {hoje} />
	</div>

	<div class="mg-panel rounded-2xl p-4">
		<h3 class="mb-2 text-sm font-semibold text-foreground">Histórico de registros</h3>
		{#if registrosRecentes.length === 0}
			<p class="py-4 text-center text-sm text-muted-foreground">Nenhuma falta registrada nesta disciplina.</p>
		{:else}
			<ul class="divide-y divide-border">
				{#each registrosRecentes as r (r.id)}
					<li class="flex items-center gap-2 py-2.5">
						<div class="min-w-0 flex-1">
							<p class="text-sm font-medium text-foreground tabular-nums">{formatarData(r.data)}</p>
							<p class="truncate text-xs text-muted-foreground">
								{nomeDiaSemana(r.data)} · {r.aulas} {r.aulas === 1 ? 'aula' : 'aulas'}{#if r.obs}
									· {r.obs}{/if}
							</p>
						</div>
						<button
							type="button"
							class="mg-icon-btn h-10 w-10"
							aria-label="Editar falta de {formatarData(r.data)}"
							title="Editar"
							onclick={() => onEditar(r)}
						>
							<Pencil class="h-4 w-4" />
						</button>
						<button
							type="button"
							class="mg-icon-btn h-10 w-10 hover:!text-red-700 dark:hover:!text-red-400"
							aria-label="Excluir falta de {formatarData(r.data)}"
							title="Excluir"
							onclick={() => onExcluir(r)}
						>
							<Trash2 class="h-4 w-4" />
						</button>
					</li>
				{/each}
			</ul>
		{/if}
	</div>

	<details class="mg-panel group rounded-2xl p-4" open={!disciplina.horario}>
		<summary class="flex cursor-pointer list-none items-center gap-2 text-sm font-semibold text-foreground">
			<Clock class="h-4 w-4 text-muted-foreground" aria-hidden="true" />
			Horário usado no cálculo
			<span class="ml-auto text-xs font-normal text-muted-foreground group-open:hidden">Alterar</span>
		</summary>
		<p class="mt-2 text-xs text-muted-foreground">
			{#if disciplina.origemHorario}
				{horarioLegivel(disciplina.horario)} — {ORIGEM[disciplina.origemHorario]}. O horário define quantas
				aulas vale cada dia e os dias sugeridos.
			{:else}
				Não achamos sua turma na oferta deste período. Escolha a turma ou digite o código de horário do
				SIGAA para contar as faltas por aula.
			{/if}
		</p>

		{#if disciplina.turmas.length > 0}
			<label for="turma-{disciplina.codigo}" class="mt-3 mb-1.5 block text-xs font-medium text-foreground">Turma</label>
			<select
				id="turma-{disciplina.codigo}"
				class="mg-sunken min-h-11 w-full rounded-xl px-3 text-sm text-foreground"
				value={disciplina.origemHorario === 'manual' ? '' : (disciplina.salvos.idTurma ?? disciplina.idTurmaReal ?? '')}
				onchange={(e) => {
					const v = (e.currentTarget as HTMLSelectElement).value;
					onEscolherTurma(v === '' ? null : Number(v));
				}}
			>
				<option value="">{disciplina.origemHorario === 'manual' ? 'Usando o código digitado' : 'Escolha a turma'}</option>
				{#each disciplina.turmas as t (t.id)}
					<option value={t.id}>
						Turma {t.turma} · {horarioLegivel(t.horario)}{t.docente ? ` · ${t.docente}` : ''}{t.id ===
						disciplina.idTurmaReal
							? ' (sua matrícula)'
							: ''}
					</option>
				{/each}
			</select>
		{/if}

		<form class="mt-3" onsubmit={salvarHorarioManual}>
			<label for="horario-{disciplina.codigo}" class="mb-1.5 block text-xs font-medium text-foreground">
				Código de horário do SIGAA
			</label>
			<div class="flex gap-2">
				<input
					id="horario-{disciplina.codigo}"
					class="mg-sunken min-h-11 min-w-0 flex-1 rounded-xl px-3 text-sm uppercase text-foreground"
					placeholder="24M12"
					autocomplete="off"
					aria-invalid={!!erroHorario}
					aria-describedby={erroHorario ? `horario-erro-${disciplina.codigo}` : undefined}
					bind:value={horarioDigitado}
				/>
				<button type="submit" class="mg-btn mg-btn-secondary min-h-11 px-4">
					{horarioDigitado.trim() ? 'Usar horário' : 'Limpar'}
				</button>
			</div>
			{#if erroHorario}
				<p id="horario-erro-{disciplina.codigo}" class="mt-1.5 text-xs text-red-700 dark:text-red-400" role="alert">
					{erroHorario}
				</p>
			{/if}
		</form>
	</details>
</section>
