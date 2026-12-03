import * as Y from 'yjs';
import { DeckCardInterface } from '$lib/sync/deck-card-interface.svelte';
import { DeckLedger, type DeckStruct, type LedgerOnUpdateCallback } from '@repo/schema-sync';
import { getContext, setContext } from 'svelte';
import { type TagDocStateOnParsedCallback, TagDocState } from '$lib/editor/tag-doc.svelte';
import type { VeldtSettings } from '$lib/settings';
import { typedEntries, type DeepPartial } from '@repo/ts-utils/object';
import { ViewStateInterface } from './view-state.svelte';
import { sync_client } from '$lib/sync/client';
import type { FormatOverrides, FormatDetails } from '@repo/schema-sync/src/format';
import { get_format_details, combine_format_details } from '$lib/formats';

const DECK_CARD_INTERFACE_KEY = Symbol('deck_card_interface');

export class DeckEditInterface {
	private deck_card_interface: DeckCardInterface;
	private tag_doc_state: TagDocState;

	private view_state: ViewStateInterface;
	private ledger: DeckLedger;
	private _format_overrides: FormatOverrides = $state() as FormatOverrides;
	private _format: string | null = $state(null);
	private deck_struct: DeckStruct;

	constructor(deck: DeckStruct) {
		if (!deck.get('document')) {
			deck.set('document', new Y.Text(''));
		}
		const ytext = deck.get('document') as Y.Text;
		this.deck_struct = deck;

		this.view_state = new ViewStateInterface(
			() => this.ledger,
			() => this.tag_doc_state.parsed
		);
		this.deck_card_interface = new DeckCardInterface(() => this.ledger);
		// TODO, replace with actual replica id
		this.ledger = new DeckLedger(deck, sync_client.doc, 'test', {
			onUpdate: (...p) => this.on_ledger_update(...p)
		});
		this.tag_doc_state = new TagDocState(ytext, (...p) => this.on_doc_parsed(...p));

		const settings_struct = deck.get('format_overrides');
		this._format_overrides = settings_struct.toJSON();
		settings_struct.observe((e) => {
			for (const key of e.keysChanged) {
				//@ts-expect-error; it's ok to assign non setting values. Maybe in the future we can add schema validation
				this._format_overrides[key] = settings_struct.get(key);
			}
		});

		this._format = deck.get('format');
		deck.observe((e) => {
			if (e.keysChanged.has('format')) {
				this._format = deck.get('format');
			}
		});
		// TODO: cleanup observers
	}

	private on_ledger_update: LedgerOnUpdateCallback = (...props) => {
		this.view_state.handle_ledger_update(...props);
		this.deck_card_interface.handle_ledger_update(...props);
	};

	private on_doc_parsed: TagDocStateOnParsedCallback = (...props) => {
		this.view_state.handle_tag_doc_update(...props);
	};

	get cards() {
		return this.deck_card_interface;
	}

	get tag_doc() {
		return this.tag_doc_state;
	}

	get view() {
		return this.view_state;
	}

	get format(): string | null {
		return this._format;
	}

	get format_overrides(): FormatOverrides {
		return this._format_overrides;
	}

	get format_details(): FormatDetails {
		const base = get_format_details(this._format);
		return combine_format_details(base, this._format_overrides);
	}

	public set_format_overrides(new_overrides: Partial<FormatOverrides>) {
		const overrides_struct = this.deck_struct.get('format_overrides');
		for (const [key, value] of typedEntries(new_overrides)) {
			if (value === undefined) {
				overrides_struct.delete(key);
			} else {
				overrides_struct.set(key, value);
			}
		}
	}

	public set_settings(new_settings: Partial<FormatOverrides>) {
		this.set_format_overrides(new_settings);
	}

	get settings_overrides() {
		return {} as DeepPartial<VeldtSettings>;
	}
}

export function use_deck_edit_provider(getDeck: () => DeckStruct): DeckEditInterface {
	const deck_interface = $derived(new DeckEditInterface(getDeck()));
	setContext(DECK_CARD_INTERFACE_KEY, deck_interface);
	$effect(() => {
		setContext(DECK_CARD_INTERFACE_KEY, deck_interface);
	});
	return deck_interface;
}

export function use_deck_edit(): DeckEditInterface {
	const context = getContext(DECK_CARD_INTERFACE_KEY) as DeckEditInterface;
	return context;
}
