<script lang="ts">
	import { use_deck_edit } from '$lib/editor';
	import { use_settings } from '$lib/settings';
	import CardQuickAdd from './card-quick-add.svelte';
	import ViewDropdown from './view-dropdown.svelte';
	import Zone from './zone.svelte';

	const { jump_to_query } = $props<{
		jump_to_query: (query: string) => void;
	}>();

	const deck = use_deck_edit();

	const views = $derived(deck.tag_doc.parsed.views);
	let view_id = $state<string | null>(null);

	$effect(() => {
		if (view_id === null && views.length > 0) {
			view_id = views[0] ?? null;
		}
	});

	const {
		cards: { deckVariant }
	} = $derived(use_settings());

	const width = $derived(deckVariant === 'tile' ? 250 : 200);
</script>

<div class="pointer-events-none absolute inset-y-0 z-10">
	<div class="sticky top-10 flex w-full pl-34">
		<CardQuickAdd {jump_to_query} />
		<ViewDropdown bind:view_id />
	</div>
</div>
{#if view_id === null}
	<span>no views</span>
{:else}
	<div class="flex w-full flex-col gap-2">
		<div class="flex flex-col">
			<Zone zone={'mainboard'} {view_id} {width} />
		</div>
		{#if deck.format_details.sideboard}
			<div class="flex w-full flex-col">
				<div class="border-y-2 border-secondary text-secondary">
					<span>sideboard</span>
				</div>
				<Zone zone={'sideboard'} {view_id} {width} />
			</div>
		{/if}
		<div class="flex w-full flex-col">
			<div class="w-full border-y-2 border-primary text-primary">
				<span>considering</span>
			</div>
			<Zone zone={'considering'} {view_id} {width} />
		</div>

		<div class="h-full"></div>
	</div>
{/if}
