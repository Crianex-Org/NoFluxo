<script lang="ts">
	import { onMount } from 'svelte';
	import { goto } from '$app/navigation';
	import * as DropdownMenu from '$lib/components/ui/dropdown-menu';
	import { formatDate } from '$lib/utils';
	import { ROUTES } from '$lib/config/routes';
	import { vagaNotificacaoService } from '$lib/services/vaga-notificacao.service';
	import {
		notificacoes,
		assinarNotificacoes,
		carregarNotificacoes
	} from '$lib/stores/notificacoes';
	import { ticketsComResposta, atualizarTicketsNaoLidas } from '$lib/stores/ticketsNaoLidas';
	import { Bell, MessageCircle } from 'lucide-svelte';
	import NavTooltip from './NavTooltip.svelte';

	const naoLidasVagas = $derived($notificacoes.totalNaoLidas);
	// Cada chamado com resposta conta uma vez; sai da lista quando o aluno abre o chat.
	const totalNaoLidas = $derived(naoLidasVagas + $ticketsComResposta.length);

	async function marcarNotificacoesComoLidas() {
		try {
			await vagaNotificacaoService.marcarComoLida();
			await carregarNotificacoes();
		} catch (error) {
			console.error('Erro ao marcar notificações como lidas:', error);
		}
	}

	function handleOpenChange(open: boolean) {
		if (open) {
			void atualizarTicketsNaoLidas();
			marcarNotificacoesComoLidas();
		}
	}

	onMount(() => assinarNotificacoes());
</script>

<DropdownMenu.Root onOpenChange={handleOpenChange}>
	<NavTooltip
		label={totalNaoLidas > 0
			? `Notificações · ${totalNaoLidas} não lida${totalNaoLidas > 1 ? 's' : ''}`
			: 'Notificações'}
	>
		{#snippet children(tip)}
			<DropdownMenu.Trigger
				{...tip}
				class="aria-expanded:bg-primary/15 aria-expanded:ring-primary [&[aria-expanded=true]>svg]:text-primary relative flex h-10 w-10 shrink-0 items-center justify-center rounded-full border-none bg-transparent p-0 transition-colors hover:opacity-90 aria-expanded:ring-2"
				aria-label="Notificações"
			>
				<Bell class="text-foreground/90 h-5 w-5" />
				{#if totalNaoLidas > 0}
					<span
						class="bg-destructive text-destructive-foreground absolute -top-0.5 -right-0.5 flex h-4 min-w-4 items-center justify-center rounded-full px-1 text-[10px] leading-none font-bold"
					>
						{totalNaoLidas > 9 ? '9+' : totalNaoLidas}
					</span>
				{/if}
			</DropdownMenu.Trigger>
		{/snippet}
	</NavTooltip>
	<DropdownMenu.Content
		class="w-[calc(100vw-1.5rem)] sm:w-80"
		align="end"
		sideOffset={14}
		collisionPadding={12}
	>
		<DropdownMenu.Label class="flex items-center justify-between font-normal">
			<span>Notificações</span>
			{#if naoLidasVagas > 0}
				<button
					type="button"
					class="text-primary text-xs font-medium hover:underline"
					onclick={marcarNotificacoesComoLidas}
				>
					Marcar todas como lidas
				</button>
			{/if}
		</DropdownMenu.Label>
		<DropdownMenu.Separator />
		{#if $notificacoes.items.length === 0 && $ticketsComResposta.length === 0}
			<p class="text-muted-foreground px-2 py-4 text-center text-sm">
				Nenhuma notificação por enquanto.
			</p>
		{:else}
			<div class="flex max-h-80 flex-col gap-1 overflow-y-auto">
				{#each $ticketsComResposta as ticket (ticket.id)}
					<DropdownMenu.Item
						class="bg-secondary flex cursor-pointer items-start gap-2 px-2 py-2"
						onclick={() => goto(`${ROUTES.SUPORTE}?tab=meus&ticket=${ticket.id}`)}
					>
						<MessageCircle class="text-primary mt-0.5 h-4 w-4 shrink-0" />
						<div class="flex min-w-0 flex-col gap-0.5">
							<p class="leading-tight font-medium">Suporte respondeu seu chamado #{ticket.id}</p>
							<p class="text-muted-foreground truncate text-xs">{ticket.title}</p>
							<p class="text-primary text-xs font-medium">Abrir o chat</p>
						</div>
					</DropdownMenu.Item>
				{/each}
				{#each $notificacoes.items as notificacao (notificacao.id_notificacao)}
					<div
						class="flex flex-col gap-0.5 rounded-sm px-2 py-1.5 text-sm"
						class:bg-secondary={!notificacao.lida}
					>
						<div class="flex items-center gap-1.5">
							{#if !notificacao.lida}
								<span class="bg-primary h-1.5 w-1.5 shrink-0 rounded-full"></span>
							{/if}
							<p class="leading-none font-medium">{notificacao.titulo}</p>
						</div>
						<p class="text-muted-foreground text-xs">{notificacao.mensagem}</p>
						<p class="text-muted-foreground/70 text-[11px]">{formatDate(notificacao.created_at)}</p>
					</div>
				{/each}
			</div>
		{/if}
	</DropdownMenu.Content>
</DropdownMenu.Root>
