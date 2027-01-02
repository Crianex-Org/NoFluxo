<script lang="ts">
	import type { NodeProps } from '@xyflow/svelte';
	import SlotCard from './SlotCard.svelte';
	import type { OptativaSlot, ComplementarSlot } from '$lib/types/plano-formatura';

	// Slot de optativa/complementar no canvas: as horas dele já entram no cabeçalho do
	// semestre, então o card precisa aparecer (antes só a visão em lista o desenhava).
	let { data }: NodeProps = $props();
	const slot = $derived(data.slot as OptativaSlot | ComplementarSlot);
</script>

<div class="relative w-[260px]">
	<SlotCard {slot} />
</div>
