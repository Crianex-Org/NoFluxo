<script lang="ts">
	import { sortModerationQueue } from '$lib/services/studies-admin.service';
	import type { ModerationItem, ModerationSuspension } from '$lib/services/studies-admin.service';

	interface Props {
		items: ModerationItem[];
		pending: number;
		held: number;
		suspensions: ModerationSuspension[];
		busy?: boolean;
		onRefresh?: () => void;
		onDecide?: (id: string, status: 'visible' | 'hidden') => void;
		onSuspend?: (id: string, reason: string) => void;
		onLift?: (id: string) => void;
	}
	let {
		items,
		pending,
		held,
		suspensions,
		busy = false,
		onRefresh,
		onDecide,
		onSuspend,
		onLift
	}: Props = $props();

	const REASONS: Record<string, string> = {
		spoiler: 'spoiler',
		factual: 'erro factual',
		abuse: 'abuso',
		spam: 'spam',
		other: 'outro'
	};
	let sorted = $derived(sortModerationQueue(items));
	let suspending: string | null = $state(null);
	let reason = $state('');
	let reasonValid = $derived(reason.trim().length >= 1 && reason.trim().length <= 500);

	function reasonCounts(i: ModerationItem): string {
		const parts = Object.entries(i.reasons ?? {})
			.filter(([, n]) => n > 0)
			.map(([k, n]) => `${REASONS[k] ?? k}: ${n}`);
		return parts.length ? parts.join(' · ') : 'sem denúncias';
	}
	function age(i: ModerationItem): string {
		return i.age_hours === null || i.age_hours === undefined
			? 'idade desconhecida'
			: `há ${Math.floor(Number(i.age_hours))} h`;
	}
	function confirmSuspend(id: string) {
		if (!reasonValid) return;
		onSuspend?.(id, reason.trim());
		suspending = null;
		reason = '';
	}
</script>

<section aria-labelledby="mod-title">
	<h2 id="mod-title">Comentários denunciados</h2>
	<p class="counters">
		<span data-testid="pending-count">Pendentes: <strong>{pending}</strong></span>
		<span data-testid="held-count">Em análise (held): <strong>{held}</strong></span>
	</p>
	<button class="tap" onclick={() => onRefresh?.()} disabled={busy}>Atualizar fila</button>

	{#if sorted.length === 0}<p>Nenhum comentário pendente.</p>{/if}
	{#each sorted as i (i.id)}
		<article class="item" data-status={i.status}>
			<p class="meta">
				{#if i.status === 'held'}<span class="chip held">em análise</span>{:else}<span class="chip"
						>{i.status}</span
					>{/if}
				{#if (i.age_hours ?? 0) > 24}<span class="chip late">&gt; 24 h</span>{/if}
				<span>{age(i)}</span>
			</p>
			<p class="body">{i.body}</p>
			<p class="meta">
				Denúncias: {reasonCounts(i)} · Bloqueios: {i.blocks} · Denunciantes suspensos: {i.reporters_suspended}
			</p>
			<div class="actions">
				<button class="tap" disabled={busy} onclick={() => onDecide?.(i.id, 'visible')}
					>Manter visível</button
				>
				<button class="tap" disabled={busy} onclick={() => onDecide?.(i.id, 'hidden')}>Ocultar</button>
				<button
					class="tap danger"
					disabled={busy}
					aria-expanded={suspending === i.id}
					onclick={() => {
						suspending = suspending === i.id ? null : i.id;
						reason = '';
					}}>Suspender autor</button
				>
			</div>
			{#if suspending === i.id}
				<div class="confirm">
					<p>
						Suspender o autor oculta todos os comentários dele e impede novos até você encerrar a
						suspensão. Confirma?
					</p>
					<label
						>Motivo (1 a 500 caracteres)
						<textarea rows="3" maxlength="500" bind:value={reason}></textarea></label
					>
					<button class="tap danger" disabled={busy || !reasonValid} onclick={() => confirmSuspend(i.id)}
						>Confirmar suspensão</button
					>
					<button class="tap" onclick={() => (suspending = null)}>Cancelar</button>
				</div>
			{/if}
		</article>
	{/each}

	<h3>Suspensões ativas</h3>
	{#if suspensions.length === 0}<p>Nenhuma suspensão ativa.</p>{/if}
	{#each suspensions as s (s.id)}
		<article class="item">
			<p class="body">{s.reason}</p>
			<p class="meta">Desde {s.created_at}{s.source_comment_id ? ' · comentário ' + s.source_comment_id : ''}</p>
			<button class="tap" disabled={busy} onclick={() => onLift?.(s.id)}>Encerrar</button>
		</article>
	{/each}
</section>

<style>
	.counters {
		display: flex;
		gap: 24px;
		flex-wrap: wrap;
		font-size: 16px;
	}
	.item {
		padding: 12px;
		border-bottom: 1px solid hsl(var(--border));
	}
	.body {
		white-space: pre-wrap;
		overflow-wrap: anywhere;
	}
	.meta {
		font-size: 14px;
		display: flex;
		gap: 8px;
		flex-wrap: wrap;
		align-items: center;
	}
	.chip {
		padding: 2px 8px;
		border-radius: 999px;
		border: 1px solid hsl(var(--border));
		font-size: 12px;
		font-weight: 650;
	}
	.chip.held {
		border-color: hsl(var(--status-danger));
	}
	.chip.late {
		background: #b91c1c;
		border-color: #b91c1c;
		color: #fff;
	}
	.tap {
		min-height: 44px;
		min-width: 44px;
		padding: 10px 16px;
		margin: 6px 8px 6px 0;
		border-radius: 8px;
		border: 1px solid hsl(var(--border));
		background: hsl(var(--secondary));
		color: inherit;
		cursor: pointer;
	}
	.tap.danger {
		border-color: hsl(var(--status-danger));
	}
	.tap:disabled {
		opacity: 0.5;
		cursor: default;
	}
	.confirm {
		margin-top: 8px;
		padding: 12px;
		border: 1px solid hsl(var(--status-danger));
		border-radius: 8px;
	}
	textarea {
		display: block;
		width: 100%;
		margin-top: 6px;
		padding: 10px;
		border: 1px solid hsl(var(--border-strong));
		border-radius: 8px;
		background: hsl(var(--background));
		color: inherit;
	}
</style>
