<script lang="ts">
	import { onMount, untrack } from 'svelte';
	import { Compartment, EditorState, type Extension } from '@codemirror/state';
	import { EditorView, placeholder as PlaceholderExtension } from '@codemirror/view';
	import { cardconfluenceWithContext } from 'codemirror-lang-cardconfluence';
	import { query_client } from '$lib';
	import { veldt_style_extensions, type CodemirrorVeldtStyleVariant } from '$lib/codemirror';
	import type * as Veldt from 'codemirror-lang-veldt-deck';
	import { completionStatus } from '@codemirror/autocomplete';

	// TODO: make the with domain completion work

	let {
		doc = $bindable(''),
		deck,
		view = $bindable(),
		focused = $bindable(false),
		autofocus = true,
		// eslint-disable-next-line no-useless-assignment -- bindable so only assigned here
		completing = $bindable(false),
		placeholder = '',
		variant = 'default',
		extensions = [],
		ariaAttrs = {},
		onDocChange,
		onSubmit,
		onFocus,
		onBlur
	}: {
		doc?: string;
		deck?: Veldt.Deck | undefined;
		view?: EditorView;
		focused?: boolean;
		autofocus?: boolean;
		completing?: boolean;
		placeholder?: string;
		variant?: CodemirrorVeldtStyleVariant;
		extensions?: Extension[];
		ariaAttrs?: Record<string, string>;
		onDocChange?: (doc: string) => void;
		onSubmit?: () => void;
		onFocus?: () => void;
		onBlur?: () => void;
	} = $props();

	const getDoc = () => doc;

	let editorContainer: HTMLDivElement;

	const aria = new Compartment();

	onMount(() => {
		const state = EditorState.create({
			doc: doc,
			selection: { anchor: doc.length },
			extensions: [
				cardconfluenceWithContext({
					complete: async (pos) => {
						const domain = deck?.domain ?? '';
						let query = domain + ' (';
						const prefix_length = query.length;
						query += getDoc() + ')';

						const { from, to, options } = await query_client.autocomplete(
							{
								query
							},
							pos + prefix_length
						);

						return { options, from: from - prefix_length, to: to - prefix_length };
					}
				}),
				PlaceholderExtension(placeholder),
				EditorView.updateListener.of((update) => {
					completing = completionStatus(update.state) !== null;
					if (update.docChanged) {
						doc = update.state.doc.toString();
						onDocChange?.(doc);
					}
					if (update.focusChanged) {
						const hasFocus = update.view.hasFocus;
						focused = hasFocus;
						if (hasFocus) {
							onFocus?.();
						} else {
							onBlur?.();
						}
					}
					for (const tr of update.transactions) {
						if (tr.isUserEvent('input.complete')) {
							onSubmit?.();
						}
					}
				}),
				aria.of(EditorView.contentAttributes.of(ariaAttrs)),
				...extensions,
				...veldt_style_extensions(variant)
			]
		});

		const instance = new EditorView({
			state,
			parent: editorContainer
		});

		view = instance;

		if (autofocus) {
			instance.focus();
		}

		return () => {
			instance.destroy();
		};
	});

	$effect(() => {
		if (focused) {
			view?.focus();
		} else {
			view?.contentDOM.blur();
		}
	});

	$effect(() => {
		const c_view = untrack(() => view);

		if (c_view && doc !== c_view.state.doc.toString()) {
			c_view.dispatch({
				changes: { from: 0, to: c_view.state.doc.length, insert: doc }
			});
		}
	});
	$effect(() => {
		const attrs = ariaAttrs;
		view?.dispatch({ effects: aria.reconfigure(EditorView.contentAttributes.of(attrs)) });
	});
</script>

<div bind:this={editorContainer}></div>
