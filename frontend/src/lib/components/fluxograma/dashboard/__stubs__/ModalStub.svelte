<script lang="ts">
	let { open }: { open: boolean; onclose: () => void } = $props();
</script>

{#if open}<div data-testid="modal-aberto"></div>{/if}
