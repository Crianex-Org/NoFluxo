<script lang="ts">
	import PerfilCard from './PerfilCard.svelte';

	interface Props {
		isAnonymous: boolean;
		/** Iniciais já calculadas para o avatar. */
		iniciais: string;
		nome: string | null | undefined;
		email: string | null | undefined;
		curso?: string | null;
		matricula?: string | null;
	}

	let { isAnonymous, iniciais, nome, email, curso = null, matricula = null }: Props = $props();
</script>

<PerfilCard class="flex items-center gap-4 sm:gap-5">
	<div
		class="bg-primary text-primary-foreground flex size-16 shrink-0 items-center justify-center rounded-full text-xl font-bold shadow-[0_8px_24px_-6px_hsl(var(--primary)/0.5)] sm:size-20 sm:text-2xl"
		aria-hidden="true"
	>
		{isAnonymous ? 'V' : iniciais}
	</div>
	<div class="min-w-0">
		<h1 class="text-foreground truncate text-xl font-bold tracking-tight sm:text-2xl">
			{isAnonymous ? 'Visitante' : nome || 'Usuário'}
		</h1>
		{#if !isAnonymous && email}
			<p class="text-muted-foreground truncate text-sm">{email}</p>
		{/if}
		{#if curso || matricula}
			<p class="text-foreground/85 mt-1 text-sm">
				<span class="font-medium">{curso}</span>
				{#if matricula}
					<span class="text-muted-foreground"> · Matrícula {matricula}</span>
				{/if}
			</p>
		{/if}
	</div>
</PerfilCard>
