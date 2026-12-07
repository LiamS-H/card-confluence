<script lang="ts">
	import { Button } from '$components/ui/button';
	import { Input } from '$components/ui/input';
	import { use_deck_edit } from '$lib/editor';
	import type { DeckZone } from '@veldt/yjs-schema';

	const props: {
		zone: DeckZone;
		oracle_id: string;
		scryfall_id: string;
		count: number;
	} = $props();

	const deck = use_deck_edit();

	let string_count = $derived(props.count.toString());

	function handle_input() {
		const parsed = parseInt(string_count, 10);
		if (Number.isNaN(parsed)) return;

		const dif = parsed - props.count;
		if (dif > 0) {
			deck.cards.mutate.add_cards(props.oracle_id, props.scryfall_id, props.zone, dif);
		} else if (dif < 0) {
			deck.cards.mutate.remove_cards(props.oracle_id, props.zone, -dif);
		}
	}
</script>

<div class="flex">
	<Button
		class="h-10 w-10"
		intent="destructive"
		onclick={() => {
			deck.cards.mutate.remove_cards(props.oracle_id, props.zone, 1);
		}}>-</Button
	>
	<Input
		intent="secondary"
		variant="outline"
		class="h-10 w-20 text-center"
		bind:value={string_count}
		oninput={handle_input}
		onblur={() => (string_count = props.count.toString())}
	/>
	<Button
		class="h-10 w-10"
		onclick={() => {
			deck.cards.mutate.add_cards(props.oracle_id, props.scryfall_id, props.zone, 1);
		}}>+</Button
	>
	<span class="flex h-10 grow items-center justify-center bg-foreground text-xl text-background">
		{props.zone}
	</span>
</div>
