<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { fluxogramaStore } from '$lib/stores/fluxograma.store.svelte';
	import { planoFormaturaStore } from '$lib/stores/plano-formatura.store.svelte';
	import type { PrevisaoPlano } from '$lib/components/perfil/PrevisaoCard.svelte';
	import PageMeta from '$lib/components/seo/PageMeta.svelte';
	import PageBackground from '$lib/components/effects/PageBackground.svelte';
	import PerfilCard from '$lib/components/perfil/PerfilCard.svelte';
	import PerfilHeader from '$lib/components/perfil/PerfilHeader.svelte';
	import ResumoAcademico from '$lib/components/perfil/ResumoAcademico.svelte';
	import DesempenhoCard from '$lib/components/perfil/DesempenhoCard.svelte';
	import PrevisaoCard from '$lib/components/perfil/PrevisaoCard.svelte';
	import ProximosPassos from '$lib/components/perfil/ProximosPassos.svelte';
	import AtalhosConta from '$lib/components/perfil/AtalhosConta.svelte';
	import { authStore } from '$lib/stores/auth';
	import { ROUTES } from '$lib/config/routes';
	import { createSupabaseBrowserClient } from '$lib/supabase/client';
	import { getIntegralizacao, pct } from '$lib/services/integralizacao.service';
	import { vagaNotificacaoService } from '$lib/services/vaga-notificacao.service';
	import { getPeriodoLetivo } from '$lib/services/turmas.service';
	import { formatarIraParaExibicao } from '$lib/utils/ira';
	import { iniciais, reprovacoesPendentes, resumirDisciplinas } from '$lib/utils/resumo-perfil';
	import {
		distribuicaoMencoes,
		gerarLeads,
		registrosDoPerfil,
		ritmoMedio,
		taxaAprovacao,
		trajetoriaIraPerfil
	} from '$lib/utils/insights-perfil';
	import type { IntegralizacaoResult } from '$lib/types/matriz';
	import { FileUp } from 'lucide-svelte';

	const supabase = createSupabaseBrowserClient();

	const user = $derived($authStore.user);
	const isAnonymous = $derived($authStore.isAnonymous);
	const dados = $derived(user?.dadosFluxograma ?? null);
	const resumo = $derived(resumirDisciplinas(dados));
	const pendentes = $derived(reprovacoesPendentes(dados));
	const ira = $derived(dados ? formatarIraParaExibicao(dados.ira, dados.iraTexto) : '');

	// ── Integralização (carga horária) ─────────────────────────────────
	let integralizacao = $state<IntegralizacaoResult | null>(null);
	let carregandoIntegralizacao = $state(false);

	$effect(() => {
		const cc = dados?.matrizCurricular?.trim();
		if (!cc || !dados) {
			integralizacao = null;
			return;
		}
		let cancelado = false;
		carregandoIntegralizacao = true;
		getIntegralizacao({
			curriculoCompleto: cc,
			dadosFluxograma: dados,
			cargaHorariaIntegralizada: user?.cargaHorariaIntegralizada ?? null
		})
			.then((r) => {
				if (!cancelado) integralizacao = r;
			})
			.catch((e) => {
				console.error('Erro ao calcular integralização no perfil:', e);
				if (!cancelado) integralizacao = null;
			})
			.finally(() => {
				if (!cancelado) carregandoIntegralizacao = false;
			});
		return () => {
			cancelado = true;
		};
	});

	// ── Assinaturas de vaga (falha silenciosa → null) ──────────────────
	let assinaturasAtivas = $state<number | null>(null);

	$effect(() => {
		if (isAnonymous || !user) {
			assinaturasAtivas = null;
			return;
		}
		let cancelado = false;
		vagaNotificacaoService
			.listarMinhasAssinaturas()
			.then((lista) => {
				if (!cancelado) assinaturasAtivas = lista.filter((a) => a.ativa).length;
			})
			.catch(() => {
				if (!cancelado) assinaturasAtivas = null;
			});
		return () => {
			cancelado = true;
		};
	});

	// ── Derivados ──────────────────────────────────────────────────────
	const progressoTotal = $derived(
		integralizacao ? pct(integralizacao.exigido.chTotal, integralizacao.realizado.chTotal) : null
	);

	const naturezas = $derived(
		integralizacao
			? [
					{
						nome: 'Obrigatórias',
						realizado: integralizacao.realizado.chObrigatoria,
						exigido: integralizacao.exigido.chObrigatoria
					},
					{
						nome: 'Optativas',
						realizado: integralizacao.realizado.chOptativa,
						exigido: integralizacao.exigido.chOptativa
					},
					{
						nome: 'Complementares',
						realizado: integralizacao.realizado.chComplementar,
						exigido: integralizacao.exigido.chComplementar
					}
				]
					.filter((n) => n.exigido > 0)
					.map((n) => ({ ...n, pct: pct(n.exigido, n.realizado) }))
			: []
	);

	const registros = $derived(registrosDoPerfil(dados));
	const distribuicao = $derived(distribuicaoMencoes(registros));
	const taxa = $derived(taxaAprovacao(registros));
	const trajetoria = $derived(trajetoriaIraPerfil(dados));
	const ritmo = $derived(ritmoMedio(registros));

	// ── Previsão de formatura = a do Plano de formatura (Motor 2) ──────
	// Uma estimativa própria aqui divergia do /plano-formatura. A fonte é a mesma
	// store e o mesmo fluxo da página do plano: garante courseData, carrega as
	// preferências e gera — só se o aluno já passou pelo onboarding (sem ele o
	// plano usaria defaults que ele nunca escolheu). Plano já gerado na sessão é
	// reaproveitado.
	let previsaoFalhou = $state(false);
	/** Período letivo do backend; `null` se indisponível (o lead de histórico defasado fica de fora). */
	let periodoLetivoAtual = $state<string | null>(null);
	/** `emAulas` do backend: em férias o lead compara com o semestre que acabou. */
	let periodoLetivoEmAulas = $state<boolean | null>(null);

	onMount(async () => {
		// Visitante não tem histórico a comparar: evita a chamada.
		if (!isAnonymous) {
			getPeriodoLetivo()
				.then((p) => {
					periodoLetivoAtual = p.periodo;
					periodoLetivoEmAulas = p.emAulas;
				})
				.catch((e) => console.warn('[perfil] período letivo indisponível:', e));
		}
		if (isAnonymous || !dados) return;
		if (planoFormaturaStore.status === 'success' || planoFormaturaStore.status === 'loading') return;
		try {
			if (!fluxogramaStore.state.courseData) {
				const cc = dados.matrizCurricular?.trim();
				if (!cc) return;
				await fluxogramaStore.loadCourseDataByCurriculoCompleto(cc);
			}
			await planoFormaturaStore.loadPreferencias();
			if (!planoFormaturaStore.needsOnboarding) await planoFormaturaStore.gerar();
		} catch (e) {
			console.error('Erro ao carregar plano de formatura no perfil:', e);
			previsaoFalhou = true;
		}
	});

	const previsao = $derived.by((): PrevisaoPlano => {
		const s = planoFormaturaStore.status;
		if (s === 'success') {
			return {
				estado: 'ok',
				formatura: planoFormaturaStore.formaturaEstimada,
				semestres: planoFormaturaStore.semestresRestantes
			};
		}
		if (s === 'error' || previsaoFalhou) return { estado: 'erro' };
		if (s === 'idle' && planoFormaturaStore.needsOnboarding) return { estado: 'sem-plano' };
		return { estado: 'carregando' };
	});

	const leads = $derived(
		dados
			? gerarLeads({
					dados,
					resumo,
					reprovacoesPendentes: pendentes,
					integralizacao,
					progressoTotal,
					trajetoria,
					assinaturasAtivas,
					periodoCorrente: periodoLetivoAtual,
					emAulas: periodoLetivoEmAulas
				})
			: []
	);

	async function sair() {
		await supabase.auth.signOut();
		authStore.clear();
		goto(ROUTES.LOGIN);
	}
</script>

<PageMeta title="Meu perfil" description="Resumo da sua conta e do seu progresso no curso" noIndex={true} />

<PageBackground />

<main class="relative z-10 flex min-h-[calc(100vh-64px)] justify-center px-4 pt-6 pb-14 sm:pt-10">
	<div
		class="w-full max-w-2xl min-w-0 space-y-4 {dados && !isAnonymous ? 'lg:max-w-5xl' : ''}"
	>
		<PerfilHeader
			{isAnonymous}
			iniciais={iniciais(user?.nomeCompleto)}
			nome={user?.nomeCompleto}
			email={user?.email}
			curso={dados?.nomeCurso}
			matricula={dados?.matricula}
		/>

		{#if isAnonymous}
			<PerfilCard class="text-center">
				<p class="text-foreground font-semibold">Você está navegando como visitante</p>
				<p class="text-muted-foreground mx-auto mt-1 max-w-sm text-sm">
					Crie uma conta para salvar seu histórico e acompanhar seu progresso aqui.
				</p>
				<button
					type="button"
					class="btn-primary mt-4"
					onclick={() => {
						authStore.clear();
						goto(ROUTES.LOGIN);
					}}
				>
					Entrar / Criar conta
				</button>
			</PerfilCard>
		{:else if dados}
			<div class="space-y-4 lg:grid lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)] lg:items-start lg:gap-4 lg:space-y-0">
				<div class="min-w-0 space-y-4">
					<ResumoAcademico
						{ira}
						semestreAtual={dados.semestreAtual}
						matrizCurricular={dados.matrizCurricular}
						{resumo}
						{integralizacao}
						{carregandoIntegralizacao}
						{progressoTotal}
						{naturezas}
					/>
					<DesempenhoCard {distribuicao} taxaAprovacao={taxa} {trajetoria} />
				</div>
				<div class="min-w-0 space-y-4">
					<ProximosPassos {leads} />
					<PrevisaoCard {ritmo} {previsao} suspensoes={dados.suspensoes?.length ?? 0} />
					<AtalhosConta temDados={true} onSair={sair} />
				</div>
			</div>
		{:else}
			<PerfilCard class="text-center">
				<p class="text-foreground font-semibold">Você ainda não importou seu histórico</p>
				<p class="text-muted-foreground mx-auto mt-1 max-w-sm text-sm">
					Envie o PDF do SIGAA para ver aqui seu IRA, disciplinas concluídas e quanto falta para
					formar.
				</p>
				<a href={ROUTES.UPLOAD_HISTORICO} class="btn-primary mt-4">
					<FileUp class="size-4" aria-hidden="true" />
					Importar histórico
				</a>
			</PerfilCard>

			<AtalhosConta temDados={false} onSair={sair} />
		{/if}
	</div>
</main>

<style>
	.btn-primary {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		gap: 0.45rem;
		padding: 0.65rem 1.35rem;
		border: none;
		border-radius: 12px;
		font-size: 0.875rem;
		font-weight: 600;
		color: hsl(var(--primary-foreground));
		background: hsl(var(--primary));
		cursor: pointer;
		transition: filter 0.15s ease;
	}

	.btn-primary:hover {
		filter: brightness(1.06);
	}

	.btn-primary:focus-visible {
		outline: none;
		box-shadow: 0 0 0 3px hsl(var(--ring) / 0.35);
	}
</style>
