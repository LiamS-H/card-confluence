<script lang="ts">
	import * as Popover from '$components/ui/popover';
	import * as Card from '$components/ui/card';
	import { Button, type ButtonProps } from './ui/button';

	import { sync_client } from '$lib/sync/client';
	import Input from './ui/input/input.svelte';
	import type { FormatDetails, FormatOverrides } from '@veldt/yjs-schema/src/format';
	import {
		combine_format_details,
		get_cannonical_format_name,
		get_settings_from_format,
		format_details as formats
	} from '$lib/formats';
	import FormatSelector from '$components/format-selector.svelte';
	import Combobox, { type ComboboxItem } from './ui/combobox';
	import { use_config } from '$lib/sync/use-config.svelte';
	import { typedEntries } from '@repo/ts-utils/object';
	import { parseVeldtDeck, type View } from 'codemirror-lang-veldt-deck';

	let isOpen = $state(false);
	let isLoading = $state(false);
	let isDetailsOpen = $state(false);
	let hasDetailsOpened = $state(false);
	let template_id = $state('');
	let template_raw = $state('');

	const config = use_config();
	const template = $derived(config.configData.templates[template_id] ?? null);

	const templates: ComboboxItem[] = $derived(
		typedEntries(config.configData.templates).map(([id, template]) => {
			return { value: id, label: template.title, data: template.template };
		})
	);

	const {
		children,
		oncreate,
		default_format = 'commander',
		...button_props
	}: ButtonProps & { oncreate: (id: string) => void; default_format?: string } = $props();

	let format = $state('');

	const cannonical_format = $derived.by(() => {
		// if (highlighted !== '') {
		// 	return get_cannonical_format_name(highlighted);
		// }

		if (format !== '') {
			return get_cannonical_format_name(format);
		}
		return get_cannonical_format_name(default_format);
	});

	const format_details: FormatDetails | null = $derived(
		cannonical_format ? get_settings_from_format(cannonical_format) : null
	);

	let title = $state('');
	let format_overrides: FormatOverrides = $state({
		sideboard: undefined,
		commander: undefined,
		maxcopies: undefined,
		mindeck: undefined,
		maxdeck: undefined,
		maxsideboard: undefined
	});

	let enabled = $derived(
		!isLoading && title && template_id && (cannonical_format || hasDetailsOpened)
	);

	async function create() {
		isLoading = true;
		const id = await sync_client.create_deck(
			title,
			cannonical_format ?? undefined,
			format_overrides,
			template
		);
		isOpen = false;
		oncreate(id);
	}

	const display_format_details: FormatDetails = $derived(
		combine_format_details(format_details ?? formats.commander, format_overrides)
	);
</script>

<Popover.Root bind:open={isOpen}>
	<Popover.Trigger>
		{#snippet child({ props })}
			<Button
				{...props}
				{...button_props}
				intent="default"
				variant={isOpen ? 'fixed' : 'outline'}
				onclick={() => (isOpen = !isOpen)}
			>
				{@render children()}
			</Button>
		{/snippet}
	</Popover.Trigger>
	<Popover.Content class="w-80">
		<Card.Root intent="default" class="w-full">
			<Card.Header class="border-2" intent="default"
				><span class="text-xl">new deck</span></Card.Header
			>
			<Card.Body class="gap-2">
				<div class="flex">
					<span
						class="flex items-center bg-foreground px-2 text-xl text-background has-[+input:focus]:bg-primary"
					>
						title
					</span>
					<Input
						placeholder="unnamed deck"
						class="w-full grow pl-2"
						variant="outline"
						bind:value={title}
					/>
				</div>
				<div class="flex">
					<span
						class="flex items-center bg-foreground px-2 text-xl text-background has-[+*>input:focus]:bg-primary"
					>
						format
					</span>
					<FormatSelector bind:value={format} placeholder={default_format} />
				</div>
				<Button
					class="w-full border-0"
					variant={isDetailsOpen ? 'fixed' : 'ghost'}
					intent="secondary"
					size="sm"
					onclick={() => {
						isDetailsOpen = !isDetailsOpen;
						hasDetailsOpened = true;
					}}>advanced {isDetailsOpen ? '-' : '+'}</Button
				>
				{#if isDetailsOpen}
					<div class="flex flex-col">
						<Button
							variant={display_format_details.commander ? 'fixed' : 'fixed-empty'}
							intent={format_overrides.commander !== undefined &&
							format_overrides.commander !== format_details?.commander
								? 'secondary'
								: 'default'}
							onclick={() =>
								(format_overrides.commander =
									format_overrides.commander !== undefined
										? undefined
										: !display_format_details.commander)}
						>
							commander
						</Button>

						<Button
							variant={display_format_details.sideboard ? 'fixed' : 'fixed-empty'}
							intent={format_overrides.sideboard !== undefined &&
							format_overrides.sideboard !== format_details?.sideboard
								? 'secondary'
								: 'default'}
							onclick={() =>
								(format_overrides.sideboard =
									format_overrides.sideboard !== undefined
										? undefined
										: !display_format_details.sideboard)}
						>
							sideboard
						</Button>

						<div class="flex">
							<span
								class={'flex items-center bg-foreground px-2 text-xl text-background has-[+input:focus]:bg-primary' +
									(format_overrides.maxcopies !== undefined &&
									format_overrides.maxcopies !== format_details?.maxcopies
										? ' bg-secondary'
										: '')}
							>
								max copies
							</span>
							<Input
								placeholder={display_format_details.maxcopies?.toString() ?? '∞'}
								class={`w-10 pl-2 ${format_overrides.maxcopies !== undefined && format_overrides.maxcopies !== format_details?.maxcopies ? 'border-secondary text-secondary' : ''}`}
								variant="outline"
								value={format_overrides.maxcopies === undefined
									? ''
									: (format_overrides.maxcopies?.toString() ?? '∞')}
								oninput={(e) => {
									const raw = e.currentTarget.value.trim();
									if (raw === '') {
										format_overrides.maxcopies = undefined;
										return;
									}

									const parsed = Number(raw);
									if (Number.isNaN(parsed)) {
										return;
									}

									const clamped = Math.min(99, Math.max(1, Math.floor(parsed)));
									format_overrides.maxcopies = clamped === 99 ? null : clamped;
								}}
							/>
						</div>
					</div>
				{/if}

				<div class="flex">
					<span
						class="flex items-center bg-foreground px-2 text-xl text-background has-[+*>input:focus]:bg-primary"
					>
						template
					</span>
					<Combobox
						bind:value={template_id}
						bind:inputValue={template_raw}
						placeholder="template"
						items={templates}
					/>
				</div>
				{#if template !== null}
					{@const deck = parseVeldtDeck(template.template)}
					<div class="flex flex-col">
						{#each deck.views as view_id (view_id)}
							{@const view = deck.objects.get(view_id) as View}
							<div class="">
								<span>{view_id}</span>
								<div class="flex flex-wrap gap-1 pl-2">
									<span>{view.children.map((c) => c.slice(view_id.length + 1)).join(', ')}</span>
								</div>
							</div>
						{/each}
					</div>
				{/if}

				<Button disabled={!enabled} class="w-full" intent="primary" onclick={create}>create</Button>
			</Card.Body>
		</Card.Root>
	</Popover.Content>
</Popover.Root>
