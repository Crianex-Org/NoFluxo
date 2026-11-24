<script lang="ts">
	import { previewDocument } from '$lib/services/studies-authoring';
	let { text = '' }: { text: string } = $props();
	let source = $derived(previewDocument(text));
</script>

<iframe title="Prévia de texto e fórmulas" sandbox="allow-scripts" srcdoc={source} class="preview"
></iframe>

<style>
	.preview {
		width: 100%;
		min-height: 280px;
		border: 1px solid hsl(var(--border));
		border-radius: 12px;
		background: white;
	}
</style>
