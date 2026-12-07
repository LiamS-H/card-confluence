<script lang="ts">
	import { use_query, type QueryResultRow } from '$lib';
	import CodemirrorQueryDoc from '$components/codemirror-query-doc.svelte';
	import VirtualGrid from '$components/virtual-grid.svelte';
	import { Button } from '$components/ui/button';
	import type { DeckZone } from '@veldt/yjs-schema';
	import { page } from '$app/state';
	import { afterNavigate, goto } from '$app/navigation';
	import { use_deck_edit } from '$lib/editor';
	import { query_with_domain } from '$lib/utils/veldt';
	import { ResultCard } from '$components/card';
	import CardOptionsDeck from '../card-options-deck.svelte';
	import { use_settings } from '$lib/settings';
	import { uuid_to_string } from '@repo/ts-utils/uuid';

	const deck = use_deck_edit();

	const {
		cards: { searchVariant: variant }
	} = use_settings();

	let search_query = $derived(page.url.searchParams.get('q') ?? '');

	function onDocChange(new_query: string) {
		const params = new URL(page.url).searchParams;

		if (new_query) {
			params.set('q', new_query);
		} else {
			params.delete('q');
		}

		//eslint-disable-next-line svelte/no-navigation-without-resolve
		goto(`${page.url.pathname}/?${params.toString()}`, {
			keepFocus: true,
			noScroll: true,
			replaceState: true,
			state: { from_search_box: true }
		});
	}
	const query = $derived(query_with_domain(deck.tag_doc.parsed, search_query));
	let data = use_query(() => ({ query }), 500);

	afterNavigate(() => {
		// @ts-expect-error; the type does exists just not getting type suggested
		if (page.state.from_search_box) return;

		const new_query = query_with_domain(deck.tag_doc.parsed, page.url.searchParams.get('q') ?? '');
		data.query_now({ query: new_query });
	});
	const { response } = $derived(data);

	let card_columns = $state(4);
	const add_zones: DeckZone[] = $derived(
		deck.format_details.sideboard
			? ['considering', 'mainboard', 'sideboard']
			: ['considering', 'mainboard']
	);

	let add_zone_index = $state(0);
	let zone: DeckZone = $derived(add_zones[add_zone_index % add_zones.length]);
</script>

<!-- <div class="flex h-[calc(svh-300px)] max-h-[calc(svh-300px)] flex-col"> -->
<div class="relative flex flex-col">
	<div class="sticky top-20 z-10 flex-col gap-2 bg-background pt-2">
		<CodemirrorQueryDoc deck={deck.tag_doc.parsed} doc={search_query} {onDocChange} />
		<div class="flex justify-between pt-px">
			<div class="flex items-center px-2">
				{#if response.state.loading}
					<p>Loading...</p>
				{:else if response.state.error}
					<p>Error: {response.state.message}</p>
				{:else}
					<p>{response.state.result.rows.length} cards</p>
				{/if}
			</div>
			<div class="flex flex-1 items-center px-2">
				<input
					class="w-full"
					id="native-slider"
					type="range"
					min="1"
					max="10"
					bind:value={card_columns}
				/>
			</div>

			<div class="flex w-fit items-center">
				<Button
					onclick={() => (add_zone_index = (add_zone_index + 1) % add_zones.length)}
					size="sm"
					variant="outline"
					intent={(['primary', 'default', 'secondary'] as const)[add_zone_index]}
				>
					+ to
					{zone}
				</Button>
			</div>
		</div>
	</div>
	{#if !response.state.loading && !response.state.error}
		{@const rows = response.state.result.rows}
		<VirtualGrid
			itemHeight={variant === 'img-full' ? undefined : 40}
			length={response.state.result.rows.length}
			columns={card_columns}
			overscan={10}
		>
			{#snippet item({ index, viewportRow, col })}
				{@const result = rows.at(index) as QueryResultRow}
				{const in_deck = $derived(
					deck.cards.get_card_counts(uuid_to_string(result.oracle_id))[
						zone === 'mainboard' ? zone : 'total'
					] > 0
				)}
				<div class={`${variant === 'img' ? 'p-1' : 'px-1'}`}>
					<ResultCard
						{variant}
						{result}
						key={`${viewportRow}-${col}`}
						width="100%"
						class={in_deck ? 'brightness-50 grayscale-50 sepia-50' : ''}
					>
						{#snippet options({ card, print, variant })}
							<CardOptionsDeck {card} {print} {variant} {zone} />
						{/snippet}
					</ResultCard>
				</div>
			{/snippet}
		</VirtualGrid>
	{/if}
</div>
