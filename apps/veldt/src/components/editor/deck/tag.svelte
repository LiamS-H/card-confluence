<script lang="ts">
	import { ResultCard } from '$components/card';
	import type { NormalizedExclusionTag, NormalizedTag, NormalizedUnionTag } from '$lib/editor';
	import type { CardVariant } from '$lib/settings/settings-local.svelte';
	import { typedEntries } from '@repo/ts-utils/object';
	import { string_to_uuid } from '@repo/ts-utils/uuid';
	import { parseVariantKey, type Zone } from '@veldt/yjs-schema';
	import CardOptionsDeck from '../card-options-deck.svelte';

	const {
		tag,
		variant,
		width,
		zone
	}: {
		tag: NormalizedTag | NormalizedUnionTag | NormalizedExclusionTag;
		variant: CardVariant;
		width: number;
		zone: Zone;
	} = $props();
</script>

{#if variant === 'img-full'}
	<div class="flex max-w-full flex-wrap">
		<span>{tag.parsed.label}</span>
		{#each typedEntries(tag.cards) as [oracle_id, stack] (oracle_id)}
			{@const first_variant_key = Object.keys(stack)[0]}
			{@const card_variant = parseVariantKey(first_variant_key)}
			{@const print_uuid = string_to_uuid(card_variant?.printing as string) as Uint8Array}
			{@const oracle_uuid = string_to_uuid(oracle_id as string) as Uint8Array}

			<ResultCard
				{variant}
				{width}
				result={{
					matched_prints: print_uuid,
					oracle_id: oracle_uuid
				}}
				key={oracle_id as string}
			>
				{#snippet options({ card, print })}
					<CardOptionsDeck
						{variant}
						{card}
						{print}
						zone={zone === 'removed' ? 'mainboard' : zone}
					/>
				{/snippet}
			</ResultCard>
		{/each}
	</div>
{:else if variant === 'tile'}
	<div class="flex w-fit break-inside-avoid flex-col flex-nowrap -space-y-0.5">
		<span>{tag.parsed.label}</span>
		{#each typedEntries(tag.cards) as [oracle_id, stack] (oracle_id)}
			{@const first_variant_key = Object.keys(stack)[0]}
			{@const card_variant = parseVariantKey(first_variant_key)}
			{@const print_uuid = string_to_uuid(card_variant?.printing as string) as Uint8Array}
			{@const oracle_uuid = string_to_uuid(oracle_id as string) as Uint8Array}

			<ResultCard
				{variant}
				{width}
				result={{
					matched_prints: print_uuid,
					oracle_id: oracle_uuid
				}}
				key={oracle_id as string}
			>
				{#snippet options({ card, print })}
					<CardOptionsDeck
						{variant}
						{card}
						{print}
						zone={zone === 'removed' ? 'mainboard' : zone}
					/>
				{/snippet}
			</ResultCard>
		{/each}
	</div>
{:else if variant === 'img'}
	<div class="flex w-fit break-inside-avoid flex-col flex-nowrap">
		<span>{tag.parsed.label}</span>
		{#each typedEntries(tag.cards) as [oracle_id, stack] (oracle_id)}
			{@const oracle_uuid = string_to_uuid(oracle_id as string) as Uint8Array}
			{#each typedEntries(stack) as [vkey, count] (vkey)}
				{@const print = parseVariantKey(vkey as string)}
				{@const print_uuid = string_to_uuid(print?.printing as string) as Uint8Array}
				<!-- eslint-disable-next-line svelte/require-each-key -- simple cloning for img -->
				{#each { length: count } as _}
					<ResultCard
						{variant}
						{width}
						result={{
							matched_prints: print_uuid,
							oracle_id: oracle_uuid
						}}
						key={oracle_id as string}
					>
						{#snippet options({ card, print: cardPrint })}
							<CardOptionsDeck
								{variant}
								{card}
								print={cardPrint}
								zone={zone === 'removed' ? 'mainboard' : zone}
							/>
						{/snippet}
					</ResultCard>
				{/each}
			{/each}
		{/each}
	</div>
{/if}
