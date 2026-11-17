import * as Y from 'yjs';
import { FOLD_VERSION, SCHEMA_VERSION, type Base, type Op } from './deck';
import { createFormatOverrides, type FormatOverrides, type FormatOverridesStruct } from './format';

export const DECKS_ROOT_KEY = 'decks';

export type DeckSerialized = {
	title: string;
	document: string;
	format: string;
	format_overrides: FormatOverrides;
	ops: { [key: string]: Op };
	foldVersion: number;
	schemaVersion: number;
	archived: boolean | undefined;
};

export type DecksRootMap = Y.Map<DeckStruct>;

export function getDecksRoot(doc: Y.Doc): DecksRootMap {
	return doc.getMap<DeckStruct>(DECKS_ROOT_KEY);
}

// TODO: Consider adding a cached card caps map that allows instant max card number lookups
// potentially the caps config should be reliant on some deck setting anyway
// although the inclusion of it at all raises issues with the server relying on that cap and creating a snapshots which are innacurate because of it.
// Otherwise server needs a card db with it which may be sus, though notably it only needs to be a cards.parquet.
/**
 * DeckStruct represents the Yjs Map for a single deck.
 */
export interface DeckStruct extends Y.Map<any> {
	get(key: 'title'): Y.Text;
	get(key: 'format'): string;
	get(key: 'format_overrides'): FormatOverridesStruct;
	get(key: 'document'): Y.Text;
	get(key: 'ops'): Y.Map<Op>; // flat, write-once, keyed by opId
	get(key: 'bases'): Y.Map<Base>; // keyed by String(epoch); server-written only, will be empty for a new deck, which a ledger will be fine with by defaulting to an empty base to begin
	get(key: 'foldVersion'): number;
	get(key: 'schemaVersion'): number;
	get(key: 'archived'): boolean | undefined; // soft delete

	toJSON: () => DeckSerialized;
}

export function createDeck(
	root: DecksRootMap,
	id: string,
	title?: string,
	format?: string,
	format_overrides?: FormatOverrides,
	document?: string,
): DeckStruct {
	const deck = new Y.Map<any>() as DeckStruct;
	deck.set('title', new Y.Text(title ?? ''));
	deck.set('format', format ?? null);
	deck.set('format_overrides', createFormatOverrides(format_overrides));
	deck.set('document', new Y.Text(document ?? ''));
	deck.set('ops', new Y.Map());
	deck.set('bases', new Y.Map());
	deck.set('foldVersion', FOLD_VERSION);
	deck.set('schemaVersion', SCHEMA_VERSION);
	root.set(id, deck);

	return deck;
}

export function createDecksDoc(): Y.Doc {
	const doc = new Y.Doc();
	return doc;
}
