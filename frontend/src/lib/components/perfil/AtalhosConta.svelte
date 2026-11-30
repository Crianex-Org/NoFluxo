<script lang="ts">
	import {
		ArrowRight,
		Calculator,
		CalendarDays,
		FileUp,
		Search,
		GraduationCap,
		LayoutDashboard,
		LifeBuoy,
		LogOut
	} from 'lucide-svelte';
	import PerfilCard from './PerfilCard.svelte';
	import { ROUTES } from '$lib/config/routes';

	interface Props {
		/** Há histórico importado (habilita atalhos dependentes dele). */
		temDados: boolean;
		onSair: () => void;
	}

	let { temDados, onSair }: Props = $props();

	const atalhosComDados = [
		{ href: ROUTES.MONTADOR_GRADE, rotulo: 'Minha grade / montar grade', icone: CalendarDays },
		{ href: ROUTES.BUSCAR_TURMAS, rotulo: 'Buscar turmas', icone: Search },
		{ href: ROUTES.MEU_FLUXOGRAMA, rotulo: 'Abrir meu fluxograma', icone: LayoutDashboard },
		{ href: ROUTES.PLANO_FORMATURA, rotulo: 'Plano de formatura', icone: GraduationCap },
		{ href: ROUTES.SIMULADOR_IRA, rotulo: 'Simulador de IRA', icone: Calculator },
		{ href: ROUTES.UPLOAD_HISTORICO, rotulo: 'Atualizar histórico', icone: FileUp }
	];
</script>

<PerfilCard tag="nav" ariaLabel="Atalhos da conta" compacto>
	<ul>
		{#if temDados}
			{#each atalhosComDados as a (a.href)}
				<li>
					<a href={a.href} class="atalho">
						<a.icone class="size-4" aria-hidden="true" />
						<span>{a.rotulo}</span>
						<ArrowRight class="ml-auto size-4 opacity-60" aria-hidden="true" />
					</a>
				</li>
			{/each}
		{/if}
		<li>
			<a href={ROUTES.SUPORTE} class="atalho">
				<LifeBuoy class="size-4" aria-hidden="true" />
				<span>Suporte</span>
				<ArrowRight class="ml-auto size-4 opacity-60" aria-hidden="true" />
			</a>
		</li>
		<li>
			<button type="button" class="atalho atalho--sair" onclick={onSair}>
				<LogOut class="size-4" aria-hidden="true" />
				<span>Sair da conta</span>
			</button>
		</li>
	</ul>
</PerfilCard>

<style>
	.atalho {
		display: flex;
		width: 100%;
		align-items: center;
		gap: 0.75rem;
		min-height: 2.75rem;
		padding: 0.5rem 0.85rem;
		border: none;
		border-radius: 12px;
		background: none;
		font-size: 0.9375rem;
		font-weight: 500;
		text-align: left;
		color: hsl(var(--foreground));
		cursor: pointer;
		transition: background 0.15s ease;
	}

	.atalho--sair {
		color: hsl(var(--destructive));
	}

	.atalho:hover {
		background: hsl(var(--foreground) / 0.05);
	}

	.atalho:focus-visible {
		outline: none;
		box-shadow: 0 0 0 3px hsl(var(--ring) / 0.35);
	}
</style>
