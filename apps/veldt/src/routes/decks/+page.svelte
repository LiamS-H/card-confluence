<script lang="ts">
	import DeckMetaCard from '$components/deck-meta-card.svelte';
	import { use_decks } from '$lib';
	import NewDeckButton from '$components/new-deck-button.svelte';

	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';

	const decks = use_decks();
</script>

<NewDeckButton
	oncreate={(id) => {
		goto(resolve(`/decks/guest/${id}/edit`));
	}}>new +</NewDeckButton
>

{#each decks.ids as id (id)}
	<ul>
		<li>
			<DeckMetaCard {id} edit />
		</li>
	</ul>
{/each}
