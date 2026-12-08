<!-- frontend/src/lib/components/layout/navbar/MobileDrawer.svelte
     Menu lateral do mobile. Ordem por prioridade de uso: conta (cabeçalho fixo) →
     navegação → conta/suporte → preferências (recolhidas) → Sair/Entrar (rodapé fixo).
     Tema e acessibilidade ficam num bloco recolhível porque a lista de interruptores
     ocupava a tela inteira e escondia a navegação; o atalho de acessibilidade também
     continua no ícone da barra superior. -->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { tick } from 'svelte';
	import { Button } from '$lib/components/ui/button';
	import { authStore } from '$lib/stores/auth';
	import { theme } from '$lib/stores/theme';
	import { a11yActiveCount } from '$lib/stores/a11y';
	import { ROUTES } from '$lib/config/routes';
	import {
		X,
		LifeBuoy,
		LogOut,
		LogIn,
		GitBranch,
		ShieldCheck,
		UserRound,
		ChevronDown,
		Settings2
	} from 'lucide-svelte';
	import { ticketsNaoLidas } from '$lib/stores/ticketsNaoLidas';
	import ModeToggle from './ModeToggle.svelte';
	import A11yMenu from '$lib/components/a11y/A11yMenu.svelte';
	import { type NavEntry, isEntryActive, isLinkActive } from './nav-config';
	import type { UserModel } from '$lib/types';

	interface Props {
		open: boolean;
		entries: NavEntry[];
		pathname: string;
		isAuthenticated: boolean;
		isAnonymous: boolean;
		user: UserModel | null;
		isAdmin: boolean;
		onClose: () => void;
		onLogout: () => void;
	}

	let { open, entries, pathname, isAuthenticated, isAnonymous, user, isAdmin, onClose, onLogout }: Props =
		$props();

	let prefsOpen = $state(false);
	let closeBtn = $state<HTMLButtonElement | null>(null);

	const THEME_LABEL = { light: 'Claro', dark: 'Escuro', system: 'Sistema' } as const;
	const prefsSummary = $derived(
		`Tema ${THEME_LABEL[$theme].toLowerCase()}` +
			($a11yActiveCount > 0
				? ` · ${$a11yActiveCount} ${$a11yActiveCount === 1 ? 'recurso ativo' : 'recursos ativos'}`
				: '')
	);

	const inicial = $derived(user?.nomeCompleto?.trim().charAt(0).toUpperCase() || 'U');

	// Ao abrir: foco no botão de fechar (leitor de tela entra no menu) e preferências recolhidas.
	$effect(() => {
		if (!open) return;
		prefsOpen = false;
		tick().then(() => closeBtn?.focus());
	});

	// Backdrop is not keyboard-focusable (tabindex="-1") and nothing auto-focuses it, so
	// Escape is handled at the window level instead, guarded to only act while open.
	function handleWindowKeydown(e: KeyboardEvent) {
		if (open && e.key === 'Escape') onClose();
	}
</script>

<svelte:window onkeydown={handleWindowKeydown} />

{#if open}
	<!-- svelte-ignore a11y_no_static_element_interactions -->
	<!-- svelte-ignore a11y_click_events_have_key_events -->
	<div
		class="fixed inset-0 z-[9998] bg-black/50 backdrop-blur-[2px]"
		onclick={onClose}
		role="button"
		tabindex="-1"
		aria-label="Fechar menu"
	></div>
	<div class="mobile-drawer-portal" role="dialog" aria-modal="true" aria-label="Menu">
		<!-- Cabeçalho fixo: quem está logado + fechar -->
		<header class="drawer-header">
			{#if isAuthenticated}
				<div class="flex min-w-0 items-center gap-3">
					<span class="drawer-avatar" aria-hidden="true">{isAnonymous ? 'V' : inicial}</span>
					<div class="min-w-0">
						{#if isAnonymous}
							<p class="truncate text-sm font-semibold text-foreground">Visitante</p>
							<p class="truncate text-xs text-muted-foreground">Modo anônimo</p>
						{:else}
							<p class="truncate text-sm font-semibold text-foreground">{user?.nomeCompleto || 'Usuário'}</p>
							<p class="truncate text-xs text-muted-foreground">{user?.email}</p>
						{/if}
					</div>
				</div>
			{:else}
				<span class="text-sm font-semibold text-foreground">Menu</span>
			{/if}
			<button
				type="button"
				class="mobile-close-btn"
				onclick={onClose}
				aria-label="Fechar menu"
				bind:this={closeBtn}
			>
				<X class="h-5 w-5" />
			</button>
		</header>

		<!-- Corpo rolável -->
		<div class="drawer-body">
			<nav aria-label="Navegação principal" class="flex flex-col gap-0.5">
				{#if isAuthenticated}
					{#each entries as entry}
						{#if entry.kind === 'link'}
							{@const LinkIcon = entry.icon}
							<a
								href={entry.href}
								class="mobile-nav-item"
								class:active={isEntryActive(entry, pathname)}
								aria-current={isEntryActive(entry, pathname) ? 'page' : undefined}
								onclick={onClose}
							>
								<LinkIcon class="h-5 w-5" />
								<span>{entry.label}</span>
							</a>
						{:else}
							<!-- Grupo (ex.: Planejamento) em grade 2×2 de atalhos: metade da altura
							     de uma lista e separa as ferramentas da navegação principal. -->
							<div class="mobile-nav-section-label" id="drawer-group-{entry.label}">{entry.label}</div>
							<ul class="drawer-tiles" aria-labelledby="drawer-group-{entry.label}">
								{#each entry.children as child}
									{@const ChildIcon = child.icon}
									<li>
										<a
											href={child.href}
											class="drawer-tile"
											class:active={isLinkActive(child.href, pathname)}
											aria-current={isLinkActive(child.href, pathname) ? 'page' : undefined}
											onclick={onClose}
										>
											<span class="drawer-tile-icon" aria-hidden="true">
												<ChildIcon class="h-5 w-5" />
											</span>
											<span class="drawer-tile-label">{child.label}</span>
											{#if child.badge}
												<span class="drawer-tile-badge">{child.badge}</span>
											{/if}
										</a>
									</li>
								{/each}
							</ul>
						{/if}
					{/each}
				{:else}
					<a
						href={ROUTES.FLUXOGRAMAS}
						class="mobile-nav-item"
						class:active={isLinkActive(ROUTES.FLUXOGRAMAS, pathname)}
						onclick={onClose}
					>
						<GitBranch class="h-5 w-5" />
						<span>Fluxogramas</span>
					</a>
				{/if}
			</nav>

			{#if isAuthenticated && (!isAnonymous || isAdmin)}
				<div class="mobile-nav-section-label">Conta</div>
				<div class="flex flex-col gap-0.5">
					{#if !isAnonymous}
						<a
							href={ROUTES.PERFIL}
							class="mobile-nav-item"
							class:active={isLinkActive(ROUTES.PERFIL, pathname)}
							onclick={onClose}
						>
							<UserRound class="h-5 w-5" />
							<span>Meu perfil</span>
						</a>
						<a
							href={$ticketsNaoLidas > 0 ? `${ROUTES.SUPORTE}?tab=meus` : ROUTES.SUPORTE}
							class="mobile-nav-item"
							class:active={isLinkActive(ROUTES.SUPORTE, pathname)}
							onclick={onClose}
						>
							<LifeBuoy class="h-5 w-5" />
							<span>Suporte</span>
							{#if $ticketsNaoLidas > 0}
								<span
									class="ml-auto flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-emerald-700 px-1 text-[10px] font-bold leading-none text-white dark:bg-[#25d366] dark:text-[#05240f]"
								>
									{$ticketsNaoLidas > 9 ? '9+' : $ticketsNaoLidas}
								</span>
							{/if}
						</a>
					{/if}
					{#if isAdmin}
						<a
							href={ROUTES.ADMIN_TICKETS}
							class="mobile-nav-item"
							class:active={isLinkActive(ROUTES.ADMIN_TICKETS, pathname)}
							onclick={onClose}
						>
							<ShieldCheck class="h-5 w-5" />
							<span>Admin</span>
						</a>
					{/if}
				</div>
			{/if}

			<!-- Preferências: recolhidas por padrão para não empurrar a navegação -->
			<div class="mt-3 border-t border-border pt-3">
				<button
					type="button"
					class="mobile-nav-item"
					aria-expanded={prefsOpen}
					aria-controls="drawer-prefs"
					onclick={() => (prefsOpen = !prefsOpen)}
				>
					<Settings2 class="h-5 w-5" />
					<span class="flex min-w-0 flex-col">
						<span>Aparência e acessibilidade</span>
						<span class="truncate text-xs font-normal text-muted-foreground">{prefsSummary}</span>
					</span>
					<ChevronDown
						class="ml-auto h-4 w-4 shrink-0 text-muted-foreground transition-transform motion-reduce:transition-none {prefsOpen
							? 'rotate-180'
							: ''}"
					/>
				</button>
				{#if prefsOpen}
					<div id="drawer-prefs" class="flex flex-col gap-4 px-1 pb-2 pt-2">
						<ModeToggle layout="segmented" />
						<A11yMenu layout="list" onnavigate={onClose} />
					</div>
				{/if}
			</div>
		</div>

		<!-- Rodapé fixo: ação de sessão sempre visível -->
		<footer class="drawer-footer">
			{#if isAuthenticated}
				{#if isAnonymous}
					<button
						type="button"
						onclick={() => {
							authStore.clear();
							onClose();
							goto(ROUTES.LOGIN);
						}}
						class="mobile-nav-item text-amber-700 dark:text-amber-400"
					>
						<LogIn class="h-5 w-5" />
						<span>Entrar / Criar conta</span>
					</button>
				{:else}
					<button
						type="button"
						onclick={() => {
							onLogout();
							onClose();
						}}
						class="mobile-nav-item text-destructive dark:text-red-400"
					>
						<LogOut class="h-5 w-5" />
						<span>Sair</span>
					</button>
				{/if}
			{:else}
				<div class="flex gap-2">
					<Button href={ROUTES.LOGIN} variant="outline" class="flex-1 rounded-full" onclick={onClose}>
						Entrar
					</Button>
					<Button href={ROUTES.SIGNUP} class="flex-1 rounded-full" onclick={onClose}>
						Criar conta
					</Button>
				</div>
			{/if}
		</footer>
	</div>
{/if}

<style>
	.mobile-drawer-portal {
		position: fixed;
		top: 0;
		right: 0;
		bottom: 0;
		width: min(320px, 88vw);
		max-width: 100vw;
		z-index: 9999;
		display: flex;
		flex-direction: column;
		padding-top: env(safe-area-inset-top, 0px);
		background: hsl(var(--card) / 0.98);
		border-left: 1px solid hsl(var(--border));
		/* Light: sombra discreta; .dark mantém o valor histórico */
		box-shadow: -16px 0 48px hsl(var(--foreground) / 0.12);
		animation: slideIn 200ms ease-out;
	}

	:global(.dark) .mobile-drawer-portal {
		box-shadow: -16px 0 48px hsl(0 0% 0% / 0.4);
	}

	@media (prefers-reduced-motion: reduce) {
		.mobile-drawer-portal {
			animation: none;
		}
	}

	@keyframes slideIn {
		from {
			transform: translateX(100%);
		}
		to {
			transform: translateX(0);
		}
	}

	.drawer-header {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: 12px;
		padding: 16px;
		border-bottom: 1px solid hsl(var(--border));
		flex-shrink: 0;
	}

	/* Só o meio rola: cabeçalho e rodapé ficam sempre à vista.
	   contain: rolar até o fim não arrasta a página atrás. */
	.drawer-body {
		flex: 1 1 auto;
		min-height: 0;
		overflow-y: auto;
		overscroll-behavior: contain;
		-webkit-overflow-scrolling: touch;
		padding: 8px 12px 12px;
	}

	.drawer-footer {
		flex-shrink: 0;
		border-top: 1px solid hsl(var(--border));
		padding: 8px 12px calc(8px + env(safe-area-inset-bottom, 0px));
	}

	.drawer-avatar {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		height: 40px;
		width: 40px;
		flex-shrink: 0;
		border-radius: 9999px;
		background: hsl(var(--primary) / 0.15);
		color: hsl(var(--primary));
		font-weight: 600;
	}

	.mobile-nav-item {
		display: flex;
		align-items: center;
		gap: 12px;
		min-height: 44px;
		padding: 10px 12px;
		border-radius: 10px;
		color: hsl(var(--foreground));
		font-weight: 500;
		text-decoration: none;
		transition: background 160ms ease;
		border: none;
		background: none;
		width: 100%;
		text-align: left;
		cursor: pointer;
		font-size: 15px;
	}

	.mobile-nav-item:hover {
		background: hsl(var(--foreground) / 0.06);
	}

	.mobile-nav-item:focus-visible {
		outline: 2px solid hsl(var(--ring));
		outline-offset: -2px;
	}

	.mobile-nav-item.active {
		background: hsl(var(--secondary) / 0.85);
		box-shadow: inset 3px 0 0 hsl(var(--primary));
	}

	.drawer-tiles {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: 8px;
		margin: 0;
		padding: 0 0 4px;
		list-style: none;
	}

	.drawer-tile {
		position: relative;
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: 8px;
		height: 100%;
		min-height: 76px;
		padding: 10px;
		border-radius: 12px;
		border: 1px solid hsl(var(--border));
		background: hsl(var(--foreground) / 0.02);
		color: hsl(var(--foreground));
		text-decoration: none;
		transition:
			background 160ms ease,
			border-color 160ms ease;
	}

	.drawer-tile:hover {
		background: hsl(var(--foreground) / 0.06);
	}

	.drawer-tile:focus-visible {
		outline: 2px solid hsl(var(--ring));
		outline-offset: 2px;
	}

	.drawer-tile.active {
		border-color: hsl(var(--primary));
		background: hsl(var(--primary) / 0.08);
	}

	.drawer-tile-icon {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		height: 32px;
		width: 32px;
		border-radius: 8px;
		background: hsl(var(--primary) / 0.12);
		color: hsl(var(--primary));
	}

	.drawer-tile-label {
		font-size: 13px;
		font-weight: 500;
		line-height: 1.25;
	}

	.drawer-tile-badge {
		position: absolute;
		top: 8px;
		right: 8px;
		border-radius: 9999px;
		border: 1px solid hsl(var(--accent-foreground) / 0.4);
		background: hsl(var(--accent));
		color: hsl(var(--accent-foreground));
		padding: 1px 6px;
		font-size: 10px;
		font-weight: 500;
	}

	@media (prefers-reduced-motion: reduce) {
		.drawer-tile {
			transition: none;
		}
	}

	.mobile-nav-section-label {
		padding: 14px 12px 4px;
		font-size: 11px;
		font-weight: 600;
		letter-spacing: 0.08em;
		text-transform: uppercase;
		color: hsl(var(--muted-foreground));
	}

	.mobile-close-btn {
		display: inline-flex;
		align-items: center;
		justify-content: center;
		height: 40px;
		width: 40px;
		flex-shrink: 0;
		border-radius: 9999px;
		border: none;
		background: hsl(var(--foreground) / 0.06);
		color: hsl(var(--muted-foreground));
		cursor: pointer;
		transition:
			background 0.15s ease,
			color 0.15s ease;
	}

	.mobile-close-btn:hover {
		background: hsl(var(--foreground) / 0.1);
		color: hsl(var(--foreground));
	}
</style>
