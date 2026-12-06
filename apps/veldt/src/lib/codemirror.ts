import { EditorState, type Extension } from '@codemirror/state';
import { EditorView, keymap, highlightActiveLine } from '@codemirror/view';
import { defaultKeymap, history, historyKeymap, indentWithTab } from '@codemirror/commands';

import { autocompletion, closeBrackets, closeBracketsKeymap } from '@codemirror/autocomplete';

import { bracketMatching, syntaxHighlighting, defaultHighlightStyle } from '@codemirror/language';

import { searchKeymap, highlightSelectionMatches } from '@codemirror/search';

import {
	rectangularSelection,
	crosshairCursor,
	highlightSpecialChars,
	drawSelection
} from '@codemirror/view';

type ThemeSpec = Parameters<typeof EditorView.theme>[0];

export type CodemirrorVeldtStyleVariant = 'default' | 'single_line';

const base_spec: ThemeSpec = {
	'&': {
		backgroundColor: 'var(--color-background)',
		color: 'var(--color-foreground)',

		fontSize: '18px',
		fontFamily: 'var(--font-sans)',

		border: '2px solid var(--color-foreground)',
		outline: 'none',
		margin: '-1px 0',

		transition: 'border-color 120ms ease, box-shadow 120ms ease'
	},

	'&.cm-focused': {
		outline: 'none',
		borderColor: 'var(--color-primary)',
		boxShadow: '0 0 0 1px var(--color-primary)'
	},

	'.cm-scroller': {
		padding: '18px',
		lineHeight: '1.55'
	},

	'.cm-content': {
		caretColor: 'var(--color-primary)'
	},

	'.cm-cursor, .cm-dropCursor': {
		borderLeft: '2px solid var(--color-primary)'
	},

	'.cm-selectionBackground, ::selection': {
		backgroundColor: 'color-mix(in srgb, var(--color-secondary) 35%, transparent) !important'
	},

	'.cm-activeLine': {
		backgroundColor: 'color-mix(in srgb, var(--color-foreground) 4%, transparent)'
	},

	/**
	 * remove gutters / line numbers
	 */
	'.cm-gutters': {
		display: 'none'
	},

	/**
	 * search
	 */
	'.cm-searchMatch': {
		backgroundColor: 'color-mix(in srgb, var(--color-primary) 22%, transparent)',
		outline: '1px solid var(--color-primary)'
	},

	'.cm-searchMatch.cm-searchMatch-selected': {
		backgroundColor: 'var(--color-primary)',
		color: 'var(--color-primary-foreground)'
	},

	/**
	 * autocomplete / tooltips
	 */
	'.cm-tooltip': {
		backgroundColor: 'var(--color-background)',
		color: 'var(--color-foreground)',
		border: '2px solid var(--color-foreground)',
		borderRadius: 0
	},

	'.cm-tooltip-autocomplete ul li[aria-selected]': {
		backgroundColor: 'var(--color-primary)',
		color: 'var(--color-primary-foreground)'
	},

	/**
	 * matching brackets
	 */
	'.cm-matchingBracket': {
		color: 'var(--color-primary)',
		fontWeight: 'bold'
	}
};

/**
 * Per-variant overrides. Only list what differs from base_spec;
 * rules are merged per selector, so everything else is inherited.
 */
const variant_overrides: Record<CodemirrorVeldtStyleVariant, ThemeSpec> = {
	default: {},

	single_line: {
		'&': {
			fontSize: '17px',
			border: '2px solid var(--color-foreground)',
			margin: '0'
		},

		// keep the colored border on focus, drop the drop shadow
		'&.cm-focused': {
			boxShadow: 'none'
		},

		'.cm-scroller': {
			padding: '2px 6px',
			lineHeight: '1.4',
			overflow: 'hidden'
		},

		// pointless on a single line
		'.cm-activeLine': {
			backgroundColor: 'transparent'
		}
	}
};

function merge_specs(base: ThemeSpec, override: ThemeSpec): ThemeSpec {
	const out: ThemeSpec = { ...base };
	for (const [selector, rules] of Object.entries(override)) {
		out[selector] = { ...out[selector], ...rules };
	}
	return out;
}

export function veldt_theme(variant: CodemirrorVeldtStyleVariant = 'default'): Extension {
	return EditorView.theme(merge_specs(base_spec, variant_overrides[variant]), { dark: true });
}

export function veldt_style_extensions(
	variant: CodemirrorVeldtStyleVariant = 'default'
): Extension[] {
	const out = [
		highlightSpecialChars(),
		history(),
		drawSelection(),

		syntaxHighlighting(defaultHighlightStyle, {
			fallback: true
		}),

		bracketMatching(),
		closeBrackets(),
		autocompletion(),

		highlightSelectionMatches(),

		keymap.of([
			indentWithTab,
			...defaultKeymap,
			...historyKeymap,
			...closeBracketsKeymap,
			...searchKeymap
		]),

		veldt_theme(variant)
	];

	if (variant === 'single_line') {
		out.push(
			EditorState.transactionFilter.of((tr) => {
				if (!tr.docChanged) return tr;

				const text = tr.newDoc.toString();

				if (!text.includes('\n')) return tr;

				return {
					changes: {
						from: 0,
						to: tr.newDoc.length,
						insert: text.replace(/[\r\n]+/g, ' ')
					}
				};
			}),
			EditorView.contentAttributes.of({ 'aria-multiline': 'false' })
		);
	} else {
		out.push(
			rectangularSelection(),
			crosshairCursor(),
			highlightActiveLine(),
			EditorState.allowMultipleSelections.of(true)
		);
	}

	return out;
}
