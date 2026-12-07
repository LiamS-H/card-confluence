<script lang="ts">
	import { use_deck_edit } from '$lib/editor';
	import { Button } from '$components/ui/button';
	import * as Popover from '$components/ui/popover';
	import { untrack } from 'svelte';

	let {
		view_id = $bindable()
	}: {
		view_id: string | null;
	} = $props();

	const deck = use_deck_edit();

	let is_open = $state(false);

	let opened_view: string | null = $state(null);
	$effect(() => {
		const open = is_open;
		untrack(() => {
			if (open) {
				opened_view = view_id;
			} else {
				opened_view = null;
			}
		});
	});

	function get_open() {
		return is_open;
	}

	function on_external_open(o: boolean) {
		if (opened_view && !o) view_id = opened_view;
		is_open = o;
	}

	const views = $derived(deck.tag_doc.parsed.views);
	const active_view = $derived(opened_view ?? view_id);
</script>

<Popover.Root bind:open={get_open, on_external_open}>
	<Popover.Trigger
		intent="secondary"
		variant={is_open ? 'fixed' : 'outline'}
		class="pointer-events-auto w-64"
		disabled={views.length <= 1}
	>
		{views.length === 0 ? 'view: none' : `view: ${active_view}`}
	</Popover.Trigger>
	<Popover.Content class="w-fit">
		<ul class="flex flex-col -space-y-1">
			{#each views as view_option (view_option)}
				<li>
					<Button
						intent="secondary"
						class="w-64"
						onmouseenter={() => {
							view_id = view_option;
						}}
						onmouseleave={() => {
							view_id = opened_view ?? view_id;
						}}
						onclick={() => {
							view_id = view_option;
							is_open = false;
						}}
					>
						{view_option}
					</Button>
				</li>
			{/each}
		</ul>
	</Popover.Content>
</Popover.Root>
