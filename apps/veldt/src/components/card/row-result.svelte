<script lang="ts">
	import { use_card } from '$lib';
	import type { QueryResultRow, DetailedCard, Print } from '$lib';
	import { match_print } from '$lib/card-confluence/query-result';
	import type { Snippet } from 'svelte';
	// This component wraps a card response and simplifies the parsing to split between Loading, Error, and CardRepresenation

	const {
		result,
		key,
		success,
		error,
		loading
	}: {
		result: QueryResultRow;
		key?: string | undefined;
		success: Snippet<[{ card: DetailedCard; print: Print }]>;
		error: Snippet<[{ message: string }]>;
		loading: Snippet<[]>;
	} = $props();

	const { card } = $derived(use_card(() => result.oracle_id, 100, key));
</script>

{#if card.state.loading}
	{@render loading()}
{:else if card.state.error}
	{@render error({ message: card.state.message })}
{:else}
	{const print = $derived(card.state.result.prints.find((p) => match_print(result, p.scryfall_id)))}

	{#if print}
		{@render success({ card: card.state.result, print })}
	{:else}
		{@render error({
			message: `${card.state.result.name}, ${result.matched_prints} Couldn't find matching print`
		})}
	{/if}
{/if}
