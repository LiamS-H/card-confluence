<script lang="ts">
	import { type NormalizedView } from '$lib/editor';
	import { use_settings } from '$lib/settings';
	import type { Zone } from '@veldt/yjs-schema';
	import Tag from './tag.svelte';

	const { view, width, zone }: { view: NormalizedView; width: number; zone: Zone } = $props();

	const {
		cards: { deckVariant: variant }
	} = $derived(use_settings());

	const child_ids = $derived.by(() => {
		if (view.parsed.settings.showUnmatched) {
			return [...view.parsed.children, ':unmatched:'];
		}
		return view.parsed.children;
	});
</script>

<div
	style={variant !== 'img-full' ? `columns: ${width}px` : undefined}
	class={variant === 'img-full' ? 'flex max-w-full flex-wrap' : ''}
>
	{#each child_ids as item_id (item_id)}
		{@const item = view.items_map.get(item_id)}
		{#if item}
			<div>
				{#if item.object === 'group'}
					<span>{item.parsed.label}</span>
					<div class="flex break-inside-avoid flex-col flex-nowrap">
						{#each item.children as child_id (child_id)}
							{@const child = view.items_map.get(child_id)}
							{#if child && child.object !== 'group'}
								<Tag tag={child} {width} {variant} {zone} />
							{/if}
						{/each}
					</div>
				{:else}
					<Tag tag={item} {width} {variant} {zone} />
				{/if}
			</div>
		{/if}
	{/each}
</div>
