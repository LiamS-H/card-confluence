import { StateField } from '@codemirror/state';
import { EditorView } from '@codemirror/view';
import * as Term from './parser/parser.terms';
// Term.Query ends up breaking, because it is parsed inside the child language

import { syntaxTree } from '@codemirror/language';
import type { EditorState, TransactionSpec } from '@codemirror/state';
import { parser } from './parser/parser';

export type DeckObject = Tag | Group | View;

export interface VirtualTag {
	object: 'virtual-tag';
	label: string;
	scope: null;
}
export interface Tag {
	object: 'tag';
	label: string;
	scope: string;
	query: string;
}

const groupDefaultSettings: GroupSettings = {};
export interface GroupSettings {}
export interface Group {
	object: 'group';
	settings: GroupSettings;
	label: string;
	scope: string;
	children: string[];
}

// TODO: It makes sense to treat the match macro like a normal group, this way
// the state and matching can be used for suggestions or to preview which keywords get included
// export interface Match {
// 	object: 'match';
// 	scope: string;
// 	children: string[];
// }

const viewDefaultSettings: ViewSettings = {
	showUnmatched: false,
	showEmpty: false
} as const;
export interface ViewSettings {
	showUnmatched: boolean;
	showEmpty: boolean;
}
export interface View {
	object: 'view';
	settings: ViewSettings;
	label: string;
	children: string[];
}

export interface Deck {
	domain: string;
	objects: Map<string, DeckObject>;
	views: string[];
}

export const deckStateField = StateField.define<Deck>({
	create(state) {
		return parseVeldtDeck(state);
	},
	update(oldTags, transaction) {
		if (!transaction.docChanged) {
			return oldTags;
		}

		return parseVeldtDeck(transaction.state);
	}
});

export function onDeckUpdate(callback: (deck: Deck) => void) {
	return EditorView.updateListener.of((update) => {
		if (update.state.field(deckStateField) !== update.startState.field(deckStateField)) {
			const currentDeck = update.state.field(deckStateField);
			callback(currentDeck);
		}
	});
}

export type CursorTag =
	| {
			tag: Tag;
			key: string;
			queryPos: number | null;
	  }
	| {
			key: 'domain';
			queryPos: number | null;
			tag: { query: string; full_query?: string };
	  };

function cursor_tag_from_state(state: EditorState): CursorTag | null {
	const cursor_tag = tagAtCursor(state, state.selection.main.head);
	if (!cursor_tag) return null;
	const { queryPos, key } = cursor_tag;
	const deck = state.field(deckStateField);
	if (key === null) {
		return {
			key: 'domain',
			queryPos,
			tag: { query: cursor_tag.query }
		};
	}
	const tag = deck.objects.get(key);
	if (!tag || tag.object !== 'tag') return null;

	return { key, queryPos, tag };
}
export const cursorTagStateField = StateField.define<CursorTag | null>({
	create(state) {
		return cursor_tag_from_state(state);
	},
	update(oldTag, transaction) {
		if (!(transaction.docChanged || transaction.selection)) {
			return oldTag;
		}
		const state = transaction.state;
		return cursor_tag_from_state(state);
	}
});

export function onCursorTagUpdate(callback: (deck: CursorTag | null) => void) {
	return EditorView.updateListener.of((update) => {
		if (update.state.field(cursorTagStateField) !== update.startState.field(cursorTagStateField)) {
			const currentTag = update.state.field(cursorTagStateField);
			callback(currentTag);
		}
	});
}

type TagAtCursor =
	| null
	| {
			queryPos: number | null;
			key: null;
			query: string;
	  }
	| {
			queryPos: number | null;
			key: string;
	  };

export function tagAtCursor(state: EditorState, pos: number): TagAtCursor {
	const tree = syntaxTree(state);
	const deck = state.field(deckStateField);

	let found: TagAtCursor = null;
	const scope: string[] = [];

	tree.iterate({
		from: pos,
		to: pos,
		enter: (node) => {
			if (found !== null) return false;
			const scope_str = scope.join(':');
			const parent: DeckObject | null = deck.objects.get(scope_str) ?? null;
			switch (node.type.id) {
				case Term.ViewDefinition:
				case Term.GroupDefinition: {
					const identifier = node.node.getChild(Term.Identifier);
					if (identifier === null) {
						return false;
					}
					const label = state.doc.sliceString(identifier.from, identifier.to);
					scope.push(label);
					return true;
				}
				case Term.DomainDefinition: {
					if (node.from > pos || pos > node.to) {
						return false;
					}

					const queryNode = node.node.getChild('Query');
					if (!queryNode) return false;

					const local_position = pos - queryNode.from;
					const cursor_query = state.doc.sliceString(queryNode.from, queryNode.to).trim();
					let query = '';

					tree.iterate({
						from: 0,
						to: node.from,
						enter: (n) => {
							if (n.type.id === Term.Program) return true;
							if (n.type.id === Term.Statement) return true;
							if (n.type.id === Term.DomainDefinition && n.to <= node.from) {
								const qNode = n.node.getChild('Query');
								if (qNode) {
									query += `(${state.doc.sliceString(qNode.from, qNode.to).trim()}) `;
								}
							}
							return false;
						}
					});

					query += '(';
					const queryPos =
						local_position >= 0 && pos <= queryNode.to ? query.length + local_position : null;
					query += `${cursor_query})`;

					tree.iterate({
						from: node.to,
						enter: (n) => {
							if (n.type.id === Term.Program) return true;
							if (n.type.id === Term.Statement) return true;
							if (n.type.id === Term.DomainDefinition && n.from >= node.to) {
								const qNode = n.node.getChild('Query');
								if (qNode) {
									query += ` (${state.doc.sliceString(qNode.from, qNode.to).trim()})`;
								}
							}
							return false;
						}
					});

					found = {
						key: null,
						queryPos,
						query
					};
					return false;
				}
				case Term.TagDefinition: {
					if (node.from > pos || pos >= node.to) {
						return true;
					}
					const queryNode = node.node.getChild('Query');
					const ident = node.node.getChild(Term.Identifier);
					if (!queryNode || !ident) return false;
					const label = state.doc.sliceString(ident.from, ident.to);
					// const query = state.doc.sliceString(queryNode.from, queryNode.to).trim();
					const key = [...scope, label].join(':');
					const position = pos - queryNode.from;
					found = {
						queryPos: position >= 0 ? position : null,
						key
					};
					return false;
				}
				// We handle this case to show the preview for tag names which are selected inside other contexts
				case Term.Identifier: {
					// parent as tag should be impossible, because Term.TagDefinition tag would have stopped exploration
					if (!parent || parent.object == 'tag') {
						return false;
					}

					const label = state.doc.sliceString(node.from, node.to);
					if (parent.label === label) {
						return false;
					}
					const scope_copy = [...scope];
					while (scope_copy.pop()) {
						const key = [...scope_copy, label].join(':');
						if (deck.objects.has(key)) {
							found = {
								queryPos: null,
								key
							};
							return false;
						}
					}
				}
			}
		},
		leave: (node) => {
			switch (node.type.id) {
				case Term.ViewDefinition:
				case Term.GroupDefinition:
					scope.pop();
			}
		}
	});

	return found;
}

function extractQueryText(
	queryNode: { from: number; to: number; getChildren: (name: string) => { from: number; to: number }[] },
	slice: (from: number, to: number) => string
): string {
	const parts = queryNode.getChildren('QueryContent');
	if (parts.length > 0) {
		return parts
			.map((part) => slice(part.from, part.to).trim())
			.filter(Boolean)
			.join(' ');
	}
	return slice(queryNode.from, queryNode.to).trim();
}

export function parseVeldtDeck(input: EditorState | string): Deck {
	const tree = typeof input === 'string' ? parser.parse(input) : syntaxTree(input);

	const slice =
		typeof input === 'string'
			? (from: number, to: number) => input.slice(from, to)
			: (from: number, to: number) => input.doc.sliceString(from, to);

	const objects: Deck['objects'] = new Map();
	const views: string[] = [];
	const scope: string[] = [];
	let domain: string = '';

	const match_definitions: {
		parent_key: string;
		match_string: string;
	}[] = [];

	tree.iterate({
		enter: (node) => {
			const scope_str = scope.join(':');
			const parent: DeckObject | null = objects.get(scope_str) ?? null;

			switch (node.type.id) {
				case Term.ViewDefinition:
				case Term.GroupDefinition:
					const identifier = node.node.getChild(Term.Identifier);
					if (identifier === null) {
						return false;
					}
					const label = slice(identifier.from, identifier.to);
					scope.push(label);
					if (node.type.is(Term.ViewDefinition)) {
						objects.set(label, {
							object: 'view',
							label,
							settings: { ...viewDefaultSettings },
							children: []
						});
						views.push(label);
					} else if (node.type.is(Term.GroupDefinition)) {
						const id = [...scope].join(':');
						objects.set(id, {
							object: 'group',
							label,
							settings: { ...groupDefaultSettings },
							scope: scope_str,
							children: []
						});
						if (parent && parent.object !== 'tag') {
							parent.children.push(id);
						}
					}

					return true;
				case Term.ParamItem: {
					if (!parent) return false;
					const param = node.node.getChild(Term.ParamKey);
					const value = node.node.getChild(Term.ParamValue);

					if (!param || !value || parent.object === 'tag') {
						return true;
					}

					const key = slice(param.from, param.to);

					if (!Object.hasOwn(parent.settings, key)) {
						return true;
					}
					const val = slice(value.from, value.to);
					// TODO: when adding linting, the type should be checked more thouroughly
					try {
						//@ts-expect-error; the key is already checked against the object
						parent.settings[key] = JSON.parse(val);
					} catch {
						//@ts-expect-error; the key is already checked against the object
						parent.settings[key] = val;
					}
					return true;
				}
				case Term.DomainDefinition: {
					const query = node.node.getChild('Query');

					if (query !== null) {
						const queryText = extractQueryText(query, slice);
						if (queryText.length > 0) {
							if (domain.length > 0) domain += ' ';
							domain += `(${queryText})`;
						}
					}
					return false;
				}
				case Term.TagDefinition: {
					const queryNode = node.node.getChild('Query');
					const ident = node.node.getChild(Term.Identifier);
					if (!ident) return false;
					const label = slice(ident.from, ident.to);
					const query = queryNode ? extractQueryText(queryNode, slice) : '';
					const id = [...scope, label].join(':');
					objects.set(id, {
						object: 'tag',
						label,
						query,
						scope: scope_str
					});

					if (parent && parent.object !== 'tag') {
						parent.children.push(id);
					}

					return false;
				}
				case Term.Identifier: {
					// when we find an identifier, we look up the tree to see which symbol should be added
					if (!parent || parent.object === 'tag') {
						return false;
					}
					const label = slice(node.from, node.to);
					if (parent.label === label) {
						return false;
					}
					const scope_copy = [...scope];
					while (scope_copy.pop()) {
						const potential_key = [...scope_copy, label].join(':');
						if (objects.has(potential_key)) {
							parent.children.push(potential_key);
							return false;
						}
					}
					parent.children.push(label);
					return true;
				}

				case Term.MatchDefinition: {
					const match = node.node.getChild(Term.MatchString);
					if (!match) return false;
					if (!parent || parent.object === 'tag') {
						return false;
					}
					let match_string = slice(match.from, match.to);
					if (match_string[0] === '"' && match_string[match_string.length - 1] === '"') {
						match_string = match_string.substring(1, match_string.length - 1);
					}
					match_definitions.push({ match_string, parent_key: scope_str });
					return false;
				}
			}
		},
		leave: (node) => {
			switch (node.type.id) {
				case Term.ViewDefinition:
				case Term.GroupDefinition:
					scope.pop();
			}
		}
	});

	// Resolve matched after all keys exist
	for (const { match_string, parent_key } of match_definitions) {
		const parent = objects.get(parent_key);
		if (!parent || parent.object === 'tag') continue;
		const matches: string[] = [];

		const contents = new Set(parent.children);

		// TODO: make more dynamic with a regex replacement that supports *
		// didn't implement now because the main features we want are simple
		// and the syntax isn't clear. We mostly want a simple way to match
		// all scope 0 tags, but match "" seems a little cumbersome for this
		if (match_string === '') {
			// TODO, this is slow for large files due to the n * m nature, could definitely be done in n + m
			for (const [key, obj] of objects) {
				if (obj.object === 'view') continue;
				if (contents.has(key)) continue;
				if (!key.includes(':')) {
					matches.push(key);
					contents.add(key);
				}
			}
		} else {
			for (const [key, obj] of objects) {
				if (obj.object === 'view') continue;
				if (contents.has(key)) continue;
				if (key.startsWith(match_string)) {
					matches.push(key);
					contents.add(key);
				}
			}
		}
		parent.children.push(...matches);
	}

	return { objects, views, domain };
}

export function addTag(state: EditorState, name: string, query: string): TransactionSpec {
	const text = `\ntag ${name} [ ${query} ]\n`;
	return {
		changes: { from: state.doc.length, insert: text }
	};
}

export function addView(state: EditorState, name: string): TransactionSpec {
	const text = `\nview ${name}() {\n\n}\n`;
	return {
		changes: { from: state.doc.length, insert: text }
	};
}
