<script lang="ts">
	/** Pré-visualização do modal de novidades, sem login nem localStorage (só em dev). */
	import ReleaseNotesModal from '$lib/components/layout/ReleaseNotesModal.svelte';
</script>

<svelte:head><title>Prévia · novidades do release</title></svelte:head>

<main class="min-h-dvh bg-background p-6 text-sm text-muted-foreground">
	Prévia do modal de novidades. Recarregue a página para reabrir.
</main>
<ReleaseNotesModal previsualizar />
