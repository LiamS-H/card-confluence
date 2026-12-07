<script lang="ts">
	import type { DeckStruct } from '@veldt/yjs-schema';
	import { sync_client } from '$lib/sync/client';
	import { Input } from '$components/ui/input';
	import Document from './document/document.svelte';
	import { Button } from '$components/ui/button';
	import Deck from './deck/deck.svelte';
	import { use_deck_edit_provider } from '$lib/editor';
	import CardSearch from './cards/card-search.svelte';
	import { page } from '$app/state';
	import { replaceState } from '$app/navigation';
	import CardDialog from './card-dialog-deck.svelte';

	const { deck }: { deck: DeckStruct } = $props();

	const deck_interface = use_deck_edit_provider(() => deck);

	const title = $derived(deck.get('title'));
	let title_string = $state('loading');

	$effect(() => {
		function sync() {
			title_string = title.toJSON();
		}

		sync();
		title.observe(sync);

		return () => {
			title.unobserve(sync);
		};
	});

	const views = ['deck', 'tags', 'card +'] as const;
	type ViewType = (typeof views)[number];

	const active_tab_index = $derived(Number(page.url.searchParams.get('tab')) || 0);
	const view = $derived<ViewType>(views[active_tab_index] ?? views[0]);

	function update_params(mutate: (params: URLSearchParams) => void) {
		const url = new URL(page.url);
		mutate(url.searchParams);
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- coming from a known url
		replaceState(url, page.state);
	}

	function switch_tab(index: number) {
		update_params((params) => {
			if (index === 0) {
				params.delete('tab');
			} else {
				params.set('tab', index.toString());
			}
		});
	}

	function jump_to_query(query: string) {
		update_params((params) => {
			const trimmed = query.trim();
			if (trimmed) {
				params.set('q', trimmed);
			} else {
				params.delete('q');
			}

			params.set('tab', '2');
		});
	}
</script>

<CardDialog />

<div class="flex h-full flex-col gap-2">
	<div class="flex items-center gap-4">
		<!-- {#if deck_interface.settings.commander && deck_interface.cards.commander.length === 0} -->
		<!-- 	<button role="dialog" class="aspect-5/7 w-50"> -->
		<!-- 		<div class="flex h-full w-full items-center justify-center border border-dashed"> -->
		<!-- 			<span>+ commander</span> -->
		<!-- 		</div> -->
		<!-- 	</button> -->
		<!-- {/if} -->
		<!-- TODO: Make commander not obey the regular view zones logic and keep the list of commanders separate from the calculated views -->
		<!-- {#each deck_interface.cards.commander as commander} -->
		<!-- 	<ResultCard -->
		<!-- 		variant={'img-full'} -->
		<!-- 		width="200px" -->
		<!-- 		result={{ -->
		<!-- 			oracle_id: string_to_uuid(commander.oracle_id) as Uint8Array, -->
		<!-- 			matched_prints: string_to_uuid(commander.instances[0].scryfall_id) as Uint8Array -->
		<!-- 		}} -->
		<!-- 	> -->
		<!-- 		{#snippet options(props)} -->
		<!-- 			<CardOptionsDeck zone="commander" {...props} /> -->
		<!-- 		{/snippet} -->
		<!-- 	</ResultCard> -->
		<!-- {/each} -->
		<div class="flex">
			<Input
				placeholder="Unnamed Deck"
				type="text"
				value={title_string}
				oninput={(event) => {
					const newValue = event.currentTarget.value;
					sync_client.doc.transact(() => {
						title.delete(0, title.length);
						title.insert(0, newValue);
					});
				}}
			/>
		</div>
	</div>
	<div class="relative flex h-full w-full flex-col">
		<div class="sticky top-10 z-10 flex bg-background">
			{#each views as name, index (name)}
				{#if !(view === 'deck' && name === 'card +')}
					<Button
						intent={name === view ? 'secondary' : 'primary'}
						variant={name === view ? 'fixed' : 'outline'}
						onclick={() => switch_tab(index)}
					>
						{name}
					</Button>
				{/if}
			{/each}
		</div>
		{#if view === 'tags'}
			<Document {jump_to_query} />
		{:else if view === 'deck'}
			<Deck {jump_to_query} />
		{:else if view === 'card +'}
			<CardSearch />
		{/if}
	</div>
</div>
