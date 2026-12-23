<script lang="ts">
	/**
	 * Camada das animações do botão flutuante do Darcy AI (Montador e Plano de Formatura):
	 * a estrela gira ao abrir e volta como gota, respingando, ao fechar. Só enfeite: com movimento reduzido, ou
	 * sem suporte do navegador, o chat abre e fecha na hora.
	 */
	import { onDestroy, tick, untrack } from 'svelte';
	import DarcyMascote from '$lib/components/icons/DarcyMascote.svelte';
	import { movimentoReduzido } from '$lib/components/layout/ReleaseAbertura.svelte';
	import {
		contorno,
		DURACAO_IDA_MS,
		DURACAO_VOLTA_MS,
		partidaDaVolta,
		quadroIda,
		quadroVolta,
		respingos,
		type Gotinha,
		type Ponto
	} from '$lib/utils/darcy-abertura';

	interface Props {
		aberto: boolean;
		botao?: HTMLElement;
		painel?: HTMLElement;
	}

	let { aberto, botao, painel }: Props = $props();

	const AMOSTRAS = 160;
	/** Base da gota no ícone: é ela que toca o chão. */
	const BASE_GOTA = '50% 77%';
	/** Distância do centro do ícone até a base da gota, em frações do ícone. */
	const CHAO = 0.27;

	let cena = $state<'ida' | 'volta' | null>(null);
	let volta = $state.raw(quadroVolta(0));
	/** Centro do desenho, já descontada a posição da camada. */
	let centro = $state.raw<Ponto>({ x: 0, y: 0 });
	/** Gotinhas já em px, na camada. */
	let gotinhas = $state.raw<Gotinha[]>([]);
	let tamanho = $state(36);
	let camada = $state<HTMLElement>();

	let raf = 0;
	/** Ícone do botão mexido pela animação, para devolver ao normal. */
	let icone: SVGSVGElement | null = null;

	function limpar() {
		cancelAnimationFrame(raf);
		if (icone) {
			icone.style.transform = '';
			icone.style.visibility = '';
			icone = null;
		}
		gotinhas = [];
		cena = null;
	}

	onDestroy(limpar);

	// Chat aberto por outro caminho (pedido de fora, mensagem do plano): nada fica na tela.
	$effect(() => {
		if (aberto) untrack(limpar);
	});

	/** Ícone do botão, ou `null` quando não é para animar. */
	function iconeAnimavel(): SVGSVGElement | null {
		if (movimentoReduzido()) return null;
		const svg = botao?.querySelector('svg') ?? null;
		return typeof svg?.querySelector('path')?.getPointAtLength === 'function' ? svg : null;
	}

	function rodar(duracao: number, desenhar: (ms: number) => void, fim?: () => void) {
		let inicio: number | undefined;
		const passo = (agora: number) => {
			inicio ??= agora;
			const ms = agora - inicio;
			if (ms >= duracao) {
				limpar();
				fim?.();
				return;
			}
			desenhar(ms);
			raf = requestAnimationFrame(passo);
		};
		raf = requestAnimationFrame(passo);
	}

	function centroDoBotao(): Ponto {
		const b = botao?.getBoundingClientRect();
		return b ? { x: b.left + b.width / 2, y: b.top + b.height / 2 } : { x: 0, y: 0 };
	}

	/** Um ancestral com `transform` desloca o `fixed`: mede a camada em vez de supor (0,0). */
	function naCamada(p: Ponto): Ponto {
		const c = camada?.getBoundingClientRect();
		return { x: p.x - (c?.left ?? 0), y: p.y - (c?.top ?? 0) };
	}

	/** Gira a estrela no botão e então chama `concluir`, que abre o painel. */
	export function abrir(concluir: () => void) {
		if (cena === 'ida') return;
		// Clique durante a volta: cancela e abre direto.
		const direto = cena === 'volta';
		limpar();
		icone = direto ? null : iconeAnimavel();
		if (!icone) {
			concluir();
			return;
		}
		const svg = icone;
		cena = 'ida';
		rodar(
			DURACAO_IDA_MS,
			(ms) => {
				const q = quadroIda(ms);
				svg.style.transform = `rotate(${q.giro}deg) scale(${q.escala})`;
			},
			concluir
		);
	}

	/** Chama `concluir`, que fecha o painel, e traz o mascote quicando até o botão. */
	export async function fechar(concluir: () => void) {
		if (!aberto) return;
		const origem = painel?.getBoundingClientRect();
		concluir();
		await tick();
		if (aberto || !origem) return;
		icone = iconeAnimavel();
		if (!icone) return;

		icone.style.visibility = 'hidden';
		tamanho = icone.clientWidth || 36;
		volta = quadroVolta(0);
		cena = 'volta';
		await tick();
		const [corpo, ...rosto] = camada?.querySelectorAll('path') ?? [];
		if (cena !== 'volta' || !corpo) return;

		const total = corpo.getTotalLength();
		const estrela = Array.from({ length: AMOSTRAS }, (_, i) =>
			corpo.getPointAtLength((total * i) / AMOSTRAS)
		);
		const partida = partidaDaVolta(origem, centroDoBotao(), window.innerWidth);
		rodar(DURACAO_VOLTA_MS, (ms) => {
			volta = quadroVolta(ms);
			const alvo = naCamada(centroDoBotao());
			centro = { x: alvo.x + partida.x * volta.x, y: alvo.y + partida.y * volta.y };
			gotinhas = respingos(ms).map((g) => ({
				...g,
				x: alvo.x + partida.x * g.pingo + g.x * tamanho,
				y: alvo.y + (CHAO + g.y) * tamanho,
				raio: g.raio * tamanho
			}));
			corpo.setAttribute('d', contorno(estrela, volta.gota));
			for (const p of rosto) p.style.opacity = String(volta.rosto);
		});
	}
</script>

{#if cena === 'volta'}
	<div
		bind:this={camada}
		class="pointer-events-none fixed inset-0 z-[var(--z-fab)]"
		aria-hidden="true"
		data-testid="darcy-animacao"
	>
		<div
			class="absolute"
			style="left: {centro.x - tamanho / 2}px; top: {centro.y -
				tamanho /
					2}px; width: {tamanho}px; height: {tamanho}px; transform-origin: {BASE_GOTA}; transform: scale({volta.escala *
				(1 + volta.achatar * 0.7)}, {volta.escala * (1 - volta.achatar)});"
		>
			<DarcyMascote class="h-full w-full" />
		</div>
		<!-- Mesmas cores do mascote: branco com contorno escuro aparece nos dois temas. -->
		<svg class="absolute top-0 left-0 overflow-visible" width="1" height="1">
			{#each gotinhas as g, i (i)}
				<circle cx={g.x} cy={g.y} r={g.raio} fill="#fff" stroke="#1a0f2e" stroke-width="0.9" />
			{/each}
		</svg>
	</div>
{/if}
