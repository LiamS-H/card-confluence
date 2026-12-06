import type { Snippet } from 'svelte';
import { type VariantProps, tv } from 'tailwind-variants';
import type { Combobox, WithoutChildrenOrChild } from 'bits-ui';

export const comboboxVariants = tv({
	slots: {
		root: 'group relative bg-background border-foreground',
		input: 'peer w-full border-0 bg-transparent outline-none focus:ring-0',
		completion:
			'pointer-events-none absolute inset-0 flex items-center overflow-hidden whitespace-pre text-foreground opacity-50',
		content:
			'z-200 min-w-48 w-[var(--bits-combobox-anchor-width,auto)] border-2 bg-background p-1 text-foreground',
		item: 'w-full cursor-default border-2 border-background data-[highlighted]:bg-foreground/10 data-[disabled]:opacity-50'
	},
	variants: {
		intent: {
			primary: {
				root: 'focus-within:border-primary',
				input: 'focus:text-primary focus:placeholder-primary/50',
				completion: 'group-focus-within:text-primary',
				content: 'border-primary',
				item: 'text-primary data-[highlighted]:border-primary'
			},
			secondary: {
				root: 'focus-within:border-secondary',
				input: 'focus:text-secondary focus:placeholder-secondary/50',
				completion: 'group-focus-within:text-secondary',
				content: 'border-secondary',
				item: 'text-secondary data-[highlighted]:border-secondary'
			}
		},
		variant: {
			underline: { root: 'border-b-2', input: 'p-0', completion: 'pl-0' },
			outline: { root: 'border-2', input: 'p-0 pl-2', completion: 'pl-2' }
		},
		size: {
			xs: { input: 'text-base', completion: 'text-base', item: 'text-base' },
			sm: { input: 'text-xl', completion: 'text-xl', item: 'text-xl' },
			md: { input: 'text-2xl', completion: 'text-2xl', item: 'text-2xl' },
			lg: { input: 'text-3xl', completion: 'text-3xl', item: 'text-3xl' }
		}
	},
	defaultVariants: { intent: 'primary', variant: 'outline', size: 'md' }
});

export type ComboboxVariants = VariantProps<typeof comboboxVariants>;

export interface ComboboxItem<T = unknown> {
	value: string;
	label: string;
	match?: string | undefined;
	disabled?: boolean;
	data?: T;
}

export type ComboboxProps<T = unknown> = ({ items: string[] } | { items: ComboboxItem<T>[] }) & {
	value?: string; // bindable
	inputValue?: string; // bindable
	onHighlight?: (item: ComboboxItem<T>) => void; // bindable
	open?: boolean; // bindable
	ref?: HTMLInputElement | null; // bindable
	placeholder: string;

	intent?: ComboboxVariants['intent'];
	variant?: ComboboxVariants['variant'];
	size?: ComboboxVariants['size'];
	class?: string; // string only, so tv's class slot call type-checks

	inputProps?: WithoutChildrenOrChild<Combobox.InputProps>;
	contentProps?: WithoutChildrenOrChild<Combobox.ContentProps>;

	itemSnippet?: Snippet<[{ item: ComboboxItem<T>; highlighted: boolean }]>;
	emptySnippet?: Snippet;
};
