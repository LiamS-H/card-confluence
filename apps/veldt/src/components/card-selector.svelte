<script lang="ts">
	import { Popover } from 'bits-ui';
	import { type Snippet } from 'svelte';
	import { Prec } from '@codemirror/state';
	import { keymap } from '@codemirror/view';
	import { use_query, type QueryResultRow } from '$lib';
	import { query_with_domain } from '$lib/utils/veldt';
	import type * as Veldt from 'codemirror-lang-veldt-deck';
	import { uuid_to_string } from '@repo/ts-utils/uuid';
	import VirtualGrid from './virtual-grid.svelte';
	import { ResultCard } from './card';
	import CodemirrorQueryDoc from '$components/codemirror-query-doc.svelte';

	let {
		deck,
		class: className,
		inputValue: doc = $bindable(''),
		focused = $bindable(false),
		placeholder = '',
		clearOnSelect = false,
		itemSnippet,
		onSelect,
		onEnter
	}: {
		deck?: Veldt.Deck;
		class?: string;
		inputValue: string;
		focused: boolean;
		placeholder?: string;
		clearOnSelect?: boolean;
		itemSnippet?: Snippet<[{ result: QueryResultRow; highlighted: boolean }]>;
		onSelect: (oracle_id: string, scryfall_id: string) => void;
		onEnter?: () => void;
	} = $props();

	const listId = $props.id();
	const queryRowId = `${listId}-query`;
	const optionId = (i: number) => `${listId}-opt-${i}`;

	let anchor = $state<HTMLElement>(null!);
	let completing = $state(false);
	let dismissed = $derived.by(() => {
		// eslint-disable-next-line @typescript-eslint/no-unused-expressions
		focused;
		// eslint-disable-next-line @typescript-eslint/no-unused-expressions
		doc;
		return false;
	});
	let highlighted_index = $derived.by<number | null>(() => {
		// eslint-disable-next-line @typescript-eslint/no-unused-expressions
		query;
		return rows.length === 1 ? 0 : null;
	});

	const open = $derived(focused && doc !== '' && !completing && !dismissed);

	const query = $derived(deck ? query_with_domain(deck, doc) : doc);
	const query_data = use_query(() => ({ query }), 500);
	const response = $derived(query_data.response);

	const rows = $derived.by(() => {
		const s = response.state;
		return s.loading || s.error ? [] : s.result.rows;
	});

	// make sure this works as a generic selector first, there will be a another wrapper component for the deck specifically which maps on selection events
	// will need to replace the regular card option with deck optin, probably a custom item renderer
	// make snippet from virtual grid an arg and allow user to provide (in this case with deck context)
	// This way we can make the displayed quick add cards display wether they have already been included in the ui, potentially even disabling when applicable

	$effect(() => {
		highlighted_index = rows.length === 1 ? 0 : null;
	});

	$effect(() => {
		const h = highlighted_index;
		if (h === null || !open) return;
		document.getElementById(optionId(h))?.scrollIntoView({ block: 'nearest' });
	});

	function activate(index: number) {
		const result = rows.at(index);
		if (!result) return;
		onSelect(uuid_to_string(result.oracle_id), uuid_to_string(result.matched_prints.slice(0, 16)));
		if (clearOnSelect) doc = '';
	}

	function search() {
		onEnter?.();
	}

	const comboKeymap = Prec.highest(
		keymap.of([
			{
				key: 'ArrowDown',
				run() {
					if (completing || doc === '') return false;
					if (dismissed) {
						dismissed = false;
						return true;
					}
					if (rows.length === 0) return true;
					highlighted_index =
						highlighted_index === null ? 0 : Math.min(highlighted_index + 1, rows.length - 1);
					return true;
				}
			},
			{
				key: 'ArrowUp',
				run() {
					if (completing || !open) return false;
					if (highlighted_index === null) return true;
					highlighted_index = highlighted_index === 0 ? null : highlighted_index - 1;
					return true;
				}
			},
			{
				key: 'Enter',
				run() {
					if (completing) return false;
					if (doc.trim() === '') return true;
					// TODO: stale-result guard. use_query is debounced, so a fast Enter can see
					// the previous query's rows. Gate on the response matching `query`,
					// or await query_now({ query }) first.
					if (highlighted_index !== null) activate(highlighted_index);
					else search();
					return true;
				}
			},
			{
				key: 'Mod-Enter',
				run() {
					if (completing || doc.trim() === '') return false;
					search();
					return true;
				}
			},
			{
				key: 'Escape',
				run() {
					if (completing) return false;
					if (open) {
						dismissed = true;
						return true;
					}
					return false;
				}
			}
		])
	);

	const ariaAttrs = $derived.by(() => {
		if (completing) return {};
		const attrs: Record<string, string> = {
			role: 'combobox',
			'aria-label': 'Add card',
			'aria-autocomplete': 'list',
			'aria-haspopup': 'listbox',
			'aria-expanded': String(open),
			'aria-controls': listId
		};
		if (open) {
			attrs['aria-activedescendant'] =
				highlighted_index === null ? queryRowId : optionId(highlighted_index);
		}
		return attrs;
	});

	const status = $derived.by(() => {
		if (!open) return '';
		const s = response.state;
		if (s.loading) return 'Loading';
		if (s.error) return `Search Error: ${s.message}`;
		const n = s.result.rows.length;
		if (n === 0) return 'No results';
		if (n === 1) return '1 result, press Enter to add';
		return `${n} results, press Enter to search`;
	});
</script>

<div bind:this={anchor} class={className}>
	<CodemirrorQueryDoc
		autofocus={false}
		variant="single_line"
		{placeholder}
		{deck}
		{ariaAttrs}
		onSubmit={() => query_data.query_now({ query })}
		bind:doc
		bind:focused
		bind:completing
		extensions={[comboKeymap]}
	/>
</div>

<div class="sr-only" role="status" aria-live="polite">{status}</div>

<Popover.Root {open}>
	<Popover.Portal>
		<Popover.Content
			customAnchor={anchor}
			align="start"
			trapFocus={false}
			onOpenAutoFocus={(e) => e.preventDefault()}
			onCloseAutoFocus={(e) => e.preventDefault()}
			onInteractOutside={(e) => {
				if (e.target instanceof Node && anchor?.contains(e.target)) e.preventDefault();
			}}
			onmousedown={(e) => e.preventDefault()}
		>
			<div role="listbox" id={listId} aria-label="Quick add results" class="w-100">
				{#if !response.state.loading && !response.state.error}
					{#if rows.length > 0}
						{@const highlighted = highlighted_index === null}
						<!-- codemirror is the key handler -->
						<!-- svelte-ignore a11y_click_events_have_key_events -->
						<div
							role="option"
							id={queryRowId}
							tabindex="-1"
							aria-selected={highlighted}
							class={`flex h-7 grow cursor-default justify-between border-2 border-foreground bg-foreground px-1 text-background ${highlighted ? 'border-primary bg-primary' : ''}`}
							onmousemove={() => (highlighted_index = null)}
							onclick={search}
						>
							<span class="truncate">search “{doc}”</span>
							<span class="shrink-0 text-sm">
								{#if response.state.loading}
									...
								{:else if response.state.error}
									error
								{:else}
									{rows.length} {rows.length === 1 ? 'result' : 'results'} · ↵
								{/if}
							</span>
						</div>
						<div role="presentation" class="max-h-124 overflow-auto overflow-x-hidden pb-1">
							<VirtualGrid itemHeight={26} length={rows.length} columns={1} overscan={10}>
								{#snippet item({ viewportRow, col, index })}
									{@const highlighted = highlighted_index === index}
									{@const result = rows.at(index) as QueryResultRow}
									{#if itemSnippet}
										{@render itemSnippet({ result, highlighted })}
									{:else}
										<div
											role="option"
											id={optionId(index)}
											tabindex="-1"
											aria-selected={highlighted}
											aria-posinset={index}
											aria-setsize={rows.length}
											onmousemove={() => (highlighted_index = index)}
											class={highlighted ? 'text-primary' : ''}
										>
											<ResultCard
												onclick={() => activate(index)}
												variant="tile"
												{result}
												key={`${viewportRow}-${col}`}
												width="100%"
											>
												{#snippet options()}
													{#if highlighted}
														<div class="bg-foreground pt-0.5">
															<div class="h-6 w-0.5 bg-primary"></div>
														</div>
													{/if}
												{/snippet}
											</ResultCard>
										</div>
									{/if}
								{/snippet}
							</VirtualGrid>
						</div>
					{:else}
						<span class="flex w-full justify-center py-1 text-muted-foreground">no suggestions</span
						>
					{/if}
				{:else if response.state.error}
					<span class="flex w-full justify-center py-1 text-destructive">
						{response.state.message}
					</span>
				{/if}
			</div>
		</Popover.Content>
	</Popover.Portal>
</Popover.Root>
