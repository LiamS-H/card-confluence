<!-- TODO: why does double tab needed for reulst -->
<script lang="ts" generics="T = unknown">
	import { Combobox, mergeProps } from 'bits-ui';
	import { comboboxVariants, type ComboboxItem, type ComboboxProps } from './combobox.types';

	let {
		items,
		value = $bindable(''),
		placeholder,
		inputValue = $bindable(''),
		open = $bindable(false),
		ref = $bindable(null),
		intent,
		variant,
		size,
		class: className,
		inputProps,
		contentProps,
		itemSnippet,
		emptySnippet
	}: ComboboxProps<T> = $props();

	const normalized_items = $derived<ComboboxItem<T>[]>(
		(items as (string | ComboboxItem<T>)[]).map((item) =>
			typeof item === 'string' ? { value: item, label: item, disabled: false } : item
		)
	);

	const styles = $derived(comboboxVariants({ intent, variant, size }));

	let anchor = $state<HTMLElement>(null!);
	// TODO: this could be very useful and bindable by parent for optimistic updating
	let highlighted_index = $state<number | null>(null);

	const completion = $derived.by(() => {
		if (highlighted_index === null) return;
		const item = normalized_items[highlighted_index];
		if (!open || !inputValue || !item) return '';
		const match = item.match ?? item.label ?? '';
		// This could be more resilient and allow matching and substr not just startswith
		return match.toLowerCase().startsWith(inputValue.toLowerCase())
			? match.slice(inputValue.length)
			: '';
	});

	$effect(() => {
		// if the parent changes the controlled value
		if (ref && ref.value !== inputValue) ref.value = inputValue;
	});

	const merged_input_props = $derived(
		mergeProps(inputProps, {
			oninput: (e: Event & { currentTarget: HTMLInputElement }) => {
				inputValue = e.currentTarget.value;
			},
			onfocus: () => (open = true)
		})
	);
</script>

<Combobox.Root
	type="single"
	loop
	allowDeselect={false}
	bind:value
	{inputValue}
	bind:open
	items={normalized_items}
>
	<div class={styles.root({ class: className })} bind:this={anchor}>
		<Combobox.Input
			onkeydown={(e) => {
				if (e.key === 'Enter') {
					if (highlighted_index === null) return;
					const highlighted = items[highlighted_index];
					inputValue = typeof highlighted === 'string' ? highlighted : highlighted.label;
				}
			}}
			bind:ref
			class={styles.input()}
			{...merged_input_props}
			{placeholder}
		/>
		<div aria-hidden="true" class={styles.completion()}>
			<span class="invisible">{inputValue}</span><span>{completion}</span>
		</div>
		<span role="status" aria-live="polite" class="sr-only">
			{open ? `${normalized_items.length} results` : ''}
		</span>
	</div>

	<Combobox.Portal>
		<Combobox.Content customAnchor={anchor} class={styles.content()} {...contentProps}>
			{#key inputValue}
				{#each normalized_items as item, index (item.value)}
					{#if itemSnippet}
						<Combobox.Item
							value={item.value}
							label={item.label}
							disabled={!!item.disabled}
							onHighlight={() => {
								highlighted_index = index;
							}}
						>
							{@render itemSnippet({ item, highlighted: highlighted_index === index })}
						</Combobox.Item>
					{:else}
						<!-- item snippet should go here, eventually (noone uses for now) -->
						<Combobox.Item
							value={item.value}
							label={item.label}
							disabled={!!item.disabled}
							onHighlight={() => {
								highlighted_index = index;
							}}
							class={styles.item()}
						>
							{item.label}
						</Combobox.Item>
					{/if}
				{:else}
					{#if emptySnippet}{@render emptySnippet()}
					{:else}
						<span class="flex w-full justify-center text-muted-foreground">no suggestions</span>
					{/if}
				{/each}
			{/key}
		</Combobox.Content>
	</Combobox.Portal>
</Combobox.Root>
