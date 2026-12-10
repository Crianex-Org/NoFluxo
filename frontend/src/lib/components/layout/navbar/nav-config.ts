// frontend/src/lib/components/layout/navbar/nav-config.ts
import { LayoutDashboard, Bot, Upload, GitBranch, GraduationCap, CalendarDays, Calculator, ArrowRightLeft, CalendarCheck } from 'lucide-svelte';
import { ROUTES } from '$lib/config/routes';

/** Tipo de um ícone lucide-svelte (componente Svelte). */
export type NavIcon = typeof GitBranch;

export interface NavChild {
	href: string;
	label: string;
	icon: NavIcon;
	/** Rótulo curto (ex.: "Em breve") exibido ao lado do label — feature em rollout gradual. */
	badge?: string;
}

export type NavEntry =
	| { kind: 'link'; href: string; label: string; icon: NavIcon }
	| { kind: 'group'; label: string; children: NavChild[] };

/**
 * Monta a lista de navegação para usuário autenticado.
 * Anônimo: só Fluxogramas (não pode planejar).
 * Disciplinas (/disciplinas) está fora da navegação por enquanto (#368); a rota continua no ar.
 * Suporte fica fora (FAB). Admin não entra aqui (vai no menu da conta).
 */
export function buildNavEntries(args: {
	isAnonymous: boolean;
	hasHistorico: boolean;
	isAdmin?: boolean;
}): NavEntry[] {
	const { isAnonymous, hasHistorico, isAdmin = false } = args;

	const fluxogramas: NavEntry = {
		kind: 'link',
		href: ROUTES.FLUXOGRAMAS,
		label: 'Fluxogramas',
		icon: GitBranch
	};
	if (isAnonymous) return [fluxogramas];

	const planejamentoChildren: NavChild[] = [
		{ href: ROUTES.PLANO_FORMATURA, label: 'Plano de Formatura', icon: GraduationCap },
		{
			href: ROUTES.MONTADOR_GRADE,
			label: 'Montador de Grade',
			icon: CalendarDays
		},
		{ href: ROUTES.SIMULADOR_IRA, label: 'Simulador de IRA', icon: Calculator },
		{ href: ROUTES.ASSISTENTE, label: 'Assistente IA', icon: Bot }
	];

	// Controle de Faltas lê as disciplinas em curso do histórico.
	if (hasHistorico) {
		planejamentoChildren.splice(3, 0, {
			href: ROUTES.CONTROLE_FALTAS,
			label: 'Controle de Faltas',
			icon: CalendarCheck
		});
	}

	// Mudança de Curso abre o seletor de curso no Meu Fluxograma (precisa de histórico carregado).
	if (hasHistorico) {
		planejamentoChildren.push({
			href: `${ROUTES.MEU_FLUXOGRAMA}?mudanca=1`,
			label: 'Mudança de Curso',
			icon: ArrowRightLeft
		});
	}

	return [
		fluxogramas,
		hasHistorico
			? { kind: 'link', href: ROUTES.MEU_FLUXOGRAMA, label: 'Meu Fluxograma', icon: LayoutDashboard }
			: { kind: 'link', href: ROUTES.UPLOAD_HISTORICO, label: 'Importar Histórico', icon: Upload },
		{
			kind: 'group',
			label: 'Planejamento',
			children: planejamentoChildren
		}
	];
}

/** Link ativo se rota igual ou for prefixo (ex.: /meu-fluxograma/ADS). */
export function isLinkActive(href: string, pathname: string): boolean {
	return pathname === href || pathname.startsWith(href + '/');
}

/** Grupo ativo se qualquer filho estiver ativo. */
export function isEntryActive(entry: NavEntry, pathname: string): boolean {
	if (entry.kind === 'link') return isLinkActive(entry.href, pathname);
	return entry.children.some((child) => isLinkActive(child.href, pathname));
}
