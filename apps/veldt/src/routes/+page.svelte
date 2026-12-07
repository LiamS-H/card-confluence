<script lang="ts">
	import { use_query, type QueryResultRow } from '$lib';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { ResultCard } from '$components/card';
	import CodemirrorQueryDoc from '$components/codemirror-query-doc.svelte';
	import VirtualGrid from '$components/virtual-grid.svelte';
	import { CardDialog } from '$components/card-dialog';
	import { get_local_settings, use_settings } from '$lib/settings';
	import { string_to_uuid } from '@repo/ts-utils/uuid';

	let query = $derived(page.url.searchParams.get('q') ?? '');
	const url_card = $derived(page.url.searchParams.get('card'));
	const url_print = $derived(page.url.searchParams.get('print'));
	let active_card_id = $derived(url_card ? string_to_uuid(url_card) : null);
	let active_print_id = $derived(url_print ? string_to_uuid(url_print) : null);

	function onDocChange(new_query: string) {
		const params = new URL(page.url).searchParams;

		if (new_query) {
			params.set('q', new_query);
		} else {
			params.delete('q');
		}

		goto(resolve(`/?${params.toString()}`), {
			keepFocus: true,
			noScroll: true,
			replaceState: true
		});
	}
	let data = use_query(() => ({ query }), 500);
	const { response } = $derived(data);

	let card_columns = $state(4);

	const {
		cards: { searchVariant: variant }
	} = use_settings();

	$effect(() => {
		console.log('local', get_local_settings().cards.searchVariant);
	});

	$effect(() => {
		console.log('merged', variant);
	});
</script>

<CardDialog
	oracle_id={active_card_id}
	print_id={active_print_id}
	on_close={() => {
		const params = new URL(page.url).searchParams;
		params.delete('card');
		params.delete('print');
		goto(resolve(`/?${params.toString()}`), {
			keepFocus: true,
			noScroll: true,
			replaceState: true
		});
	}}
/>

<div class="relative h-full">
	<div class="sticky top-10 z-10 flex-col gap-2 bg-background pt-2">
		<CodemirrorQueryDoc doc={query} {onDocChange} />
		<div class=" flex justify-between">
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

			{#if !response.state.loading && !response.state.error}{/if}
		</div>
	</div>
	{const state = $derived(response.state)}
	{#if !state.loading && !state.error}
		<VirtualGrid
			itemHeight={variant === 'img-full' ? undefined : 40}
			length={state.result.rows.length}
			columns={card_columns}
			overscan={10}
		>
			{#snippet item({ viewportRow, col, index })}
				<div class="p-1">
					<ResultCard
						{variant}
						result={state.result.rows.at(index) as QueryResultRow}
						key={`${viewportRow}-${col}`}
						width="100%"
					/>
				</div>
			{/snippet}
		</VirtualGrid>
	{/if}
</div>
