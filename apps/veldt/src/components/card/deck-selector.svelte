<script lang="ts">
	import { sync_client, use_deck_meta, use_decks } from '$lib';

	import { Button } from '$components/ui/button';
	import { DeckCardInterface } from '$lib/sync/deck-card-interface.svelte';
	import { DeckLedger, type DeckStruct } from '@veldt/yjs-schema';

	const {
		oracle_id,
		scryfall_id,
		close
	}: {
		oracle_id: string;
		scryfall_id: string;
		close: () => void;
	} = $props();

	const decks = use_decks();

	function add_card_to_deck(id: string) {
		const deck = sync_client.decks_root.get(id) as DeckStruct;
		const ledger = new DeckLedger(deck, sync_client.doc, 'test');
		const int = new DeckCardInterface(() => ledger);
		int.mutate.add_cards(oracle_id, scryfall_id, 'considering', 1);
	}
</script>

<ul class="max-h-72 overflow-y-auto">
	{#each decks.ids as id (id)}
		{const deck_query = $derived(use_deck_meta(() => id))}
		{#if deck_query.deck.error === null}
			<li>
				<!-- decide best way to check for card inclusion in deck -->
				{#if false}
					<!-- <div> -->
					<!-- 	<span class="text-xl text-muted-foreground">{deck.deck.deck.title}</span> -->
					<!-- </div> -->
				{:else}
					<Button
						onclick={() => {
							add_card_to_deck(id);
							close();
						}}
					>
						{deck_query.deck.data.title}
					</Button>
				{/if}
			</li>
		{/if}
	{/each}
</ul>
