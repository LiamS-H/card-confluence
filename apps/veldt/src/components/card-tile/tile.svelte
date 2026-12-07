<script lang="ts">
	import OracleSpan from '$components/oracle-span.svelte';
	import type { DetailedCard } from '$lib';

	const { card }: { card: DetailedCard } = $props();

	const mana = $derived.by(() => {
		if (!card.card_faces || card.card_faces.length <= 1) return card.mana_cost ?? '';
		return card.card_faces[0].mana_cost;
	});
</script>

<div class="flex h-7 min-w-0 grow bg-foreground p-0.5 [*:not(:first-child)>&]:pl-0">
	<div class="flex min-w-0 grow justify-between gap-1 bg-background px-1 text-sm">
		<span class="truncate text-foreground">{card.name}</span>
		<OracleSpan class="shrink-0 whitespace-nowrap" text={mana} />
	</div>
</div>
