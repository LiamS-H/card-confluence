<script module lang="ts">
	// eslint-disable-next-line @typescript-eslint/no-namespace -- matching a third party type library which uses a namespace
	namespace ScryfallList {
		export type ScryfallCardSymbol = {
			object: 'card_symbol';
			/**
			 * The plaintext symbol. Often surrounded with curly braces {}. Note that not all symbols are ASCII text (for example, {∞}).
			 */
			symbol: string;
			/**
			 * An alternate version of this symbol, if it is possible to write it without curly braces.
			 */
			loose_variant?: string | null;
			/**
			 * An English snippet that describes this symbol. Appropriate for use in alt text or other accessible communication formats.
			 */
			english: string;
			/**
			 * True if it is possible to write this symbol “backwards”. For example, the official symbol {U/P} is sometimes written as {P/U} or {P\U} in informal settings. Note that the Scryfall API never writes symbols backwards in other responses. This field is provided for informational purposes.
			 */
			transposable: boolean;
			/**
			 * True if this is a mana symbol.
			 */
			represents_mana: boolean;
			/**
			 * A decimal number representing this symbol’s mana value (also knowns as the converted mana cost). Note that mana symbols from funny sets can have fractional mana values.
			 */
			mana_value?: number | null;
			/**
			 * @deprecated Use {@link ScryfallCardSymbol.mana_value} instead.
			 */
			cmc?: number | null;
			/**
			 * True if this symbol appears in a mana cost on any Magic card. For example {20} has this field set to false because {20} only appears in Oracle text, not mana costs.
			 */
			appears_in_mana_costs: boolean;
			/**
			 * True if this symbol is only used on funny cards or Un-cards.
			 */
			funny: boolean;
			/**
			 * An array of colors that this symbol represents.
			 */
			colors: string[];
			/**
			 * True if the symbol is a hybrid mana symbol. Note that monocolor Phyrexian symbols aren’t considered hybrid.
			 */
			hybrid: boolean;
			/**
			 * True if the symbol is a Phyrexian mana symbol, i.e. it can be paid with 2 life.
			 */
			phyrexian: boolean;
			/**
			 * An array of plaintext versions of this symbol that Gatherer uses on old cards to describe original printed text. For example: {W} has ["oW", "ooW"] as alternates.
			 */
			gatherer_alternates?: string[] | null;
			/**
			 * A URI to an SVG image of this symbol on Scryfall’s CDNs.
			 */
			svg_uri?: string;
		};
		export type CardSymbols = {
			object: 'list';
			data: ScryfallCardSymbol[];
		};
	}

	type ScryfallError = {
		object: 'error';
		/**
		 * An integer HTTP status code for this error.
		 */
		status: number;
		/**
		 * A computer-friendly string representing the appropriate HTTP status code.
		 */
		code: string;
		/**
		 * A human-readable string explaining the error.
		 */
		details: string;
		/**
		 * A computer-friendly string that provides additional context for the main error.
		 * For example, an endpoint many generate HTTP 404 errors for different kinds of input.
		 * This field will provide a label for the specific kind of 404 failure, such as ambiguous.
		 */
		type?: string;
		/**
		 * If your input also generated non-failure warnings, they will be provided as human-readable strings in this array.
		 */
		warnings?: string[];
	};

	type ScryfallReturn = ScryfallList.CardSymbols | ScryfallError;

	type TextToken = { type: 'text'; content: string };
	type SymbolToken = { type: 'symbol'; src: string; alt: string };
	type ReminderToken = { type: 'reminder'; children: (TextToken | SymbolToken)[] };
	type Token = TextToken | SymbolToken | ReminderToken;

	const scryfallSymbolsPromise = fetch('https://api.scryfall.com/symbology', {
		headers: {
			'User-Agent': 'card-confluence/0.0',
			Accept: '*/*'
		}
	})
		.then((res) => res.json() as unknown as Promise<ScryfallReturn>)
		.then((json) => {
			if (json.object === 'error') {
				console.error('[symbols] unavailable', json);
				return {};
			}
			const map: Record<string, string> = {};
			json.data.forEach((sym) => {
				map[sym.symbol] = sym.svg_uri ?? '';
			});
			return map;
		})
		.catch((err) => {
			console.warn('[symbols] unavailable', err);
			return {};
		});

	function parseTokens(text: string, symbols: Record<string, string>): Token[] {
		const regex = /(\{[^}]+\})|([()])/g;
		const tokens: Token[] = [];
		let reminder: ReminderToken | null = null;
		let match;
		let lastIndex = 0;
		let depth = 0;

		const push = (token: TextToken | SymbolToken) => {
			(reminder ? reminder.children : tokens).push(token);
		};
		const pushText = (content: string) => {
			if (content) push({ type: 'text', content });
		};

		while ((match = regex.exec(text)) !== null) {
			pushText(text.slice(lastIndex, match.index));

			if (match[1]) {
				const symbolName = match[1].toUpperCase();
				const symbolUrl = symbols[symbolName];

				if (symbolUrl) {
					push({ type: 'symbol', src: symbolUrl, alt: symbolName });
				} else {
					pushText(match[0]);
				}
			} else if (match[2] === '(') {
				if (depth === 0) {
					reminder = { type: 'reminder', children: [] };
					tokens.push(reminder);
				}
				depth++;
				pushText('(');
			} else {
				pushText(')');
				if (depth > 0) {
					depth--;
					if (depth === 0) reminder = null;
				}
			}

			lastIndex = regex.lastIndex;
		}

		pushText(text.slice(lastIndex));
		return tokens;
	}
</script>

<script lang="ts">
	import { cn, type WithElementRef } from '$lib/utils/components';
	import type { HTMLAttributes } from 'svelte/elements';

	let {
		ref = $bindable(null),
		text,
		class: className,
		...restProps
	}: Omit<WithElementRef<HTMLAttributes<HTMLSpanElement>>, 'children'> & {
		text: string;
	} = $props();
</script>

{#snippet inline(token: TextToken | SymbolToken)}
	{#if token.type === 'symbol'}
		<img src={token.src} alt={token.alt} class="inline-block h-[1em] w-[1em] align-middle" />
	{:else}
		{token.content}
	{/if}
{/snippet}

{#await scryfallSymbolsPromise}
	<span bind:this={ref} class={cn('', className)} {...restProps}>{text}</span>
{:then symbols}
	<span bind:this={ref} class={cn('', className)} {...restProps}>
		<!-- eslint-disable-next-line svelte/require-each-key -- token are completely recalculated on text change -->
		{#each parseTokens(text, symbols) as token}
			{#if token.type === 'reminder'}
				<span class="text-muted-foreground italic">
					<!-- eslint-disable-next-line svelte/require-each-key -- token are completely recalculated on text change -->
					{#each token.children as child}{@render inline(child)}{/each}
				</span>
			{:else}
				{@render inline(token)}
			{/if}
		{/each}
	</span>
{/await}
