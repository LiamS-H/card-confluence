<script lang="ts">
	import { page } from '$app/state';
	import { CardImage, CardImageError, CardImageLoading } from '$components/card-img';
	import { CardTile, CardTileError, CardTileLoading } from '$components/card-tile';
	import { RowResult } from './index';
	import type { QueryResultRow } from '$lib';
	import type { Card as CardObj, Print } from '@card-confluence/wasm-browser';
	import type { Snippet } from 'svelte';
	import Options from './options.svelte';
	import type { CardVariant } from '$lib/settings/settings-local.svelte';
	import { uuid_to_string } from '@repo/ts-utils/uuid';
	import { set_hovered_card, clear_hovered_card } from '$lib/hover.svelte';
	import type { MouseEventHandler } from 'svelte/elements';

	export type OptionsSnippet = Snippet<[{ card: CardObj; print: Print; variant: CardVariant }]>;

	const {
		class: className,
		result,
		key,
		width,
		options: _options,
		variant,
		onclick
	}: {
		class?: string;
		result: QueryResultRow;
		key?: string;
		width: string | number;
		options?: OptionsSnippet | undefined;
		variant: CardVariant;
		onclick?: undefined | MouseEventHandler<HTMLButtonElement>;
	} = $props();
</script>

{#snippet options({ card, print }: { card: CardObj; print: Print })}
	{#if _options === null}
		<!-- no options -->
	{:else if _options}
		{@render _options({ card, print, variant })}
	{:else}
		<Options {card} {print} {variant} />
	{/if}
{/snippet}

<RowResult {result} {key}>
	{#snippet success({ card, print })}
		{const href = $derived.by(() => {
			const params = new URL(page.url).searchParams;
			params.set('card', uuid_to_string(card.oracle_id));
			params.set('print', uuid_to_string(print.scryfall_id));
			return `${page.url.pathname}?${params.toString()}`;
		})}
		{const actions = $derived.by(() => {
			if (onclick) {
				return { onclick };
			}
			return { href };
		})}
		{const handle_enter = () => {
			set_hovered_card({ card: result.oracle_id, print: print.scryfall_id });
		}}

		{#snippet card_image()}
			{#if onclick}
				<CardImage {onclick} {card} {print} {width} class={className} />
			{:else}
				<CardImage {href} {card} {print} {width} class={className} />
			{/if}
		{/snippet}

		{#if variant === 'img-full'}
			<div role="tooltip" class="relative" style:width={`${width}px`}>
				{@render card_image()}
				<div class="absolute bottom-0 left-0 z-10">
					{@render options({ card, print })}
				</div>
			</div>
		{:else if variant === 'img'}
			<div
				onmouseover={handle_enter}
				onfocus={handle_enter}
				onmouseleave={clear_hovered_card}
				onblur={clear_hovered_card}
				role="tooltip"
				class="relative mb-[-125%]"
				style:width={`${width}px`}
			>
				{@render card_image()}
			</div>
		{:else if variant === 'tile'}
			<div
				onmouseover={handle_enter}
				onfocus={handle_enter}
				onmouseleave={clear_hovered_card}
				onblur={clear_hovered_card}
				role="tooltip"
				class="flex"
				style:width={`${width}px`}
			>
				{@render options({ print, card })}
				{#if actions.onclick}
					<button class="flex min-w-0 grow" {...actions}>
						<CardTile {card} />
					</button>
				{:else}
					<a class="flex min-w-0 grow" {...actions} data-sveltekit-noscroll>
						<CardTile {card} />
					</a>
				{/if}
			</div>
		{/if}
	{/snippet}

	{#snippet loading()}
		{#if variant === 'img-full'}
			<CardImageLoading {width} />
		{:else if variant === 'img'}
			<CardImageLoading {width} />
		{:else if variant === 'tile'}
			<CardTileLoading {width} />
		{/if}
	{/snippet}

	{#snippet error({ message })}
		{#if variant === 'img-full'}
			<CardImageError {message} {width} />
		{:else if variant === 'img'}
			<CardImageError {message} {width} />
		{:else if variant === 'tile'}
			<CardTileError {width} {message} />
		{/if}
	{/snippet}
</RowResult>
