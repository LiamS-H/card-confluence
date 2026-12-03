<script lang="ts">
	import { use_deck_edit } from '$lib/editor';
	import type { Zone } from '@veldt/yjs-schema';
	import View from './view.svelte';

	const { view_id, zone, width }: { view_id: string; zone: Zone; width: number } = $props();

	const deck = use_deck_edit();

	const viewer = $derived(deck.view.get_zone_viewer(zone));

	const view = $derived(viewer.get_view(view_id));
</script>

<View {zone} {width} {view} />
