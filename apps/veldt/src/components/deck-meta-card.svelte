<script lang="ts">
	// TODO: This is bad design, there should really be an editable prop which toggles the option props.
	import { resolve } from '$app/paths';
	import { use_deck_meta } from '$lib';
	import { Button } from '$components/ui/button';

	const { id, edit }: { id: string; edit: boolean } = $props();

	const { deck, delete_deck } = use_deck_meta(() => id);
</script>

{#if deck.error !== null}
	<div>
		<span> Deck not found. </span>
	</div>
{:else}
	<div>
		<a href={resolve(`/decks/guest/${id}${edit ? '/edit' : ''}`)}>
			{deck.data.title || 'Untitled Deck'}
		</a>
		<Button intent="destructive" onclick={delete_deck}>delete</Button>
	</div>
{/if}
