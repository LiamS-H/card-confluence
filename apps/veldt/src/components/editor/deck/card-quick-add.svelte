<script lang="ts" module>
	let inputValue = $state('');
	let focused = $state(false);
</script>

<script lang="ts">
	import CardSelector from '$components/card-selector.svelte';
	import { Button } from '$components/ui/button';
	import { use_deck_edit } from '$lib/editor';

	const {
		jump_to_query
	}: {
		jump_to_query: (query: string) => void;
	} = $props();

	const deck = use_deck_edit();
</script>

<div class="pointer-events-auto flex">
	<CardSelector
		clearOnSelect
		onSelect={(oracle_id, scryfall_id) => {
			const counts = deck.cards.get_card_counts(oracle_id);
			if (counts.considering > 0 && counts.mainboard < 1) {
				deck.cards.mutate.move_cards(oracle_id, 'considering', 'mainboard', 1);
				return;
			}

			if (counts.mainboard > 0 && counts.considering === 0) {
				deck.cards.mutate.add_cards(oracle_id, scryfall_id, 'mainboard', 1);
				return;
			}

			deck.cards.mutate.add_cards(oracle_id, scryfall_id, 'considering', 1);
		}}
		onEnter={() => {
			const query = inputValue;
			jump_to_query(query);
		}}
		class="min-w-30"
		bind:focused
		bind:inputValue
		deck={deck.tag_doc.parsed}
		placeholder="card"
	/>
	<Button
		class="-ml-1"
		intent={focused ? 'primary' : 'default'}
		onclick={() => {
			const query = inputValue;
			jump_to_query(query);
		}}>+</Button
	>
</div>
