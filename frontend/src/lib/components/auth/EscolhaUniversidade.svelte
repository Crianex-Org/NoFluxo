<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { env } from '$env/dynamic/public';
	import { AlertTriangle, Loader2 } from 'lucide-svelte';
	import { authService } from '$lib/services/auth.service';
	import { authStore } from '$lib/stores/auth';
	import { hasFluxogramaData } from '$lib/types/guards';
	import { resolvePostLoginRedirect } from '$lib/utils/post-login-redirect';
	import { UNIVERSIDADES, universidadesDisponiveis, type Universidade } from '$lib/config/universidades';

	// Único ponto que lê PUBLIC_UNIVERSIDADES: com uma só, grava sem perguntar.
	const opcoes = universidadesDisponiveis(env.PUBLIC_UNIVERSIDADES);
	let escolhida = $state<Universidade | null>(null);
	let estado = $state<'verificando' | 'escolha' | 'salvando'>('verificando');
	let erro = $state('');

	function destino(temFluxograma: boolean): string {
		return resolvePostLoginRedirect(page.url.searchParams.get('next') ?? '', temFluxograma);
	}

	onMount(async () => {
		if (!(await authService.getSession())) {
			await goto('/login', { replaceState: true });
			return;
		}
		// Quem já tem linha em public.users (outra aba, recarga) não escolhe de novo.
		const existente = await authService.databaseSearchUser();
		if (existente.success) {
			authStore.setUser(existente.user);
			await goto(destino(hasFluxogramaData(existente.user)), { replaceState: true });
			return;
		}
		// Uma só universidade: grava sem perguntar, mantendo o "Preparando sua conta...".
		if (opcoes.length === 1) {
			await salvar(opcoes[0], 'verificando');
			return;
		}
		estado = 'escolha';
	});

	async function salvar(universidade: Universidade, enquanto: 'salvando' | 'verificando' = 'salvando') {
		estado = enquanto;
		erro = '';
		const r = await authService.concluirPrimeiroAcesso(universidade);
		if (r.success) {
			await goto(destino(false), { replaceState: true });
			return;
		}
		erro = r.error || 'Não foi possível salvar agora. Tente de novo.';
		estado = 'escolha';
	}

	function enviar(event: SubmitEvent) {
		event.preventDefault();
		if (escolhida && estado === 'escolha') salvar(escolhida);
	}

	async function sair() {
		await authService.signOut();
		await goto('/login');
	}
</script>

<form class="auth-form" onsubmit={enviar} novalidate>
	<div class="auth-head">
		<h1 class="auth-title">Onde você estuda?</h1>
		<p class="auth-subtitle">
			O NoFluxo mostra os cursos, as matérias e a importação do histórico da sua universidade.
		</p>
	</div>

	{#if estado === 'verificando'}
		<p class="flex items-center gap-2 text-sm text-muted-foreground" role="status">
			<Loader2 class="h-4 w-4 animate-spin" aria-hidden="true" />
			Preparando sua conta...
		</p>
	{:else}
		{#if erro}
			<div class="auth-error erro" role="alert">
				<AlertTriangle class="h-5 w-5 shrink-0 text-amber-600" aria-hidden="true" />
				<span>{erro}</span>
			</div>
		{/if}

		<fieldset class="opcoes" disabled={estado === 'salvando'}>
			<legend class="sr-only">Sua universidade</legend>
			{#each opcoes as u (u)}
				<label class="opcao" class:opcao--marcada={escolhida === u}>
					<input type="radio" name="universidade" value={u} bind:group={escolhida} class="opcao-radio" />
					<span class="opcao-sigla">{UNIVERSIDADES[u].sigla}</span>
					<span class="opcao-nome">{UNIVERSIDADES[u].nome}</span>
				</label>
			{/each}
		</fieldset>

		<button type="submit" class="auth-btn" disabled={!escolhida || estado === 'salvando'}>
			{#if estado === 'salvando'}
				<Loader2 class="h-5 w-5 animate-spin" aria-hidden="true" />
				<span>Salvando...</span>
			{:else}
				Continuar
			{/if}
		</button>

		<p class="text-center text-sm text-muted-foreground">
			Não é a sua conta?
			<button type="button" class="auth-link font-medium" onclick={sair}>Sair</button>
		</p>
	{/if}
</form>

<style>
	.auth-btn {
		display: flex;
		align-items: center;
		justify-content: center;
		gap: 0.5rem;
	}

	/* .auth-error traz margem própria; aqui o espaçamento vem do gap do .auth-form. */
	.erro {
		margin-bottom: 0;
	}

	.opcoes {
		display: flex;
		flex-direction: column;
		gap: 0.75rem;
		border: 0;
		margin: 0;
		padding: 0;
		min-width: 0;
	}

	.opcao {
		display: grid;
		grid-template-columns: auto 1fr;
		grid-template-rows: auto auto;
		column-gap: 0.75rem;
		align-items: center;
		padding: 0.9rem 1rem;
		border-radius: 14px;
		box-shadow: 0 0 0 1px hsl(var(--border-strong, var(--border)));
		cursor: pointer;
		transition:
			box-shadow 0.15s,
			background-color 0.15s;
	}

	.opcao:hover {
		background: hsl(var(--muted));
	}

	.opcao--marcada {
		box-shadow: 0 0 0 2px hsl(var(--primary));
		background: hsl(var(--primary) / 0.06);
	}

	/* Só no foco por teclado: no clique o anel de "marcada" já basta. */
	.opcao:has(.opcao-radio:focus-visible) {
		outline: 2px solid hsl(var(--primary));
		outline-offset: 2px;
	}

	.opcoes:disabled .opcao {
		cursor: default;
		opacity: 0.7;
	}

	.opcao-radio {
		grid-row: span 2;
		width: 1.1rem;
		height: 1.1rem;
		accent-color: hsl(var(--primary));
	}

	.opcao-sigla {
		font-weight: 700;
		color: hsl(var(--foreground));
	}

	.opcao-nome {
		font-size: 0.85rem;
		color: hsl(var(--muted-foreground));
	}
</style>
