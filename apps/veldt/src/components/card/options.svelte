<script lang="ts">
	// TODO: Improve the ux of adding cards to decl
	// store the last deck you added cards to, kind of like the save to playlist on youtube where it defaults to one-click add and you can press again to change it
	// improve the deck picker both in functionality and look, could do with a search bar to find the decks
	// check against the domain of a deck so that suggestions contain only decks you would want to add it to
	// add to new deck option in list of decks
	import type { Card as CardObj, Print } from '@card-confluence/wasm-browser';

	import * as Popover from '$components/ui/popover';
	import * as Card from '$components/ui/card';
	import { uuid_to_string } from '@repo/ts-utils/uuid';
	import type { CardVariant } from '$lib/settings/settings-local.svelte';
	import DeckSelector from './deck-selector.svelte';

	const {
		card,
		print,
		variant
	}: {
		card: CardObj;
		print: Print;
		variant: CardVariant;
	} = $props();

	let isOpen = $state(false);

	const oracle_id = $derived(uuid_to_string(card.oracle_id));
	const scryfall_id = $derived(uuid_to_string(print.scryfall_id));
</script>

<Popover.Root bind:open={isOpen}>
	<Popover.Trigger
		size={variant === 'img-full' ? 'md' : 'xs'}
		intent="default"
		variant={isOpen ? 'fixed' : 'outline'}
	>
		+
	</Popover.Trigger>
	<Popover.Content class="w-fit" align="start">
		<Card.Root intent="default">
			<Card.Body>
				<DeckSelector {scryfall_id} {oracle_id} close={() => (isOpen = false)} />
			</Card.Body>
		</Card.Root>
	</Popover.Content>
</Popover.Root>
