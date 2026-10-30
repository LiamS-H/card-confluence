import * as Y from 'yjs';
import { DeckCardInterface } from '$lib/sync/deck-card-interface.svelte';
import { DeckLedger, type DeckStruct, type LedgerOnUpdateCallback } from '@repo/schema-sync';
import { getContext, setContext } from 'svelte';
import { type TagDocStateOnParsedCallback, TagDocState } from '$lib/editor/tag-doc.svelte';
import type { VeldtSettings } from '$lib/settings';
import { typedEntries, type DeepPartial } from '$lib/utils/object';
import { ViewStateInterface } from './view-state.svelte';
import { sync_client } from '$lib/sync/client';
import type { DeckSettings } from '@repo/schema-sync/src/deck-settings';
import { settings } from 'node:cluster';

const DECK_CARD_INTERFACE_KEY = Symbol('deck_card_interface');

export class DeckEditInterface {
	private deck_card_interface: DeckCardInterface;
	private tag_doc_state: TagDocState;

	private view_state: ViewStateInterface;
	private ledger: DeckLedger;
	private _settings: DeckSettings = $state() as DeckSettings;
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

		const settings_struct = deck.get('settings');
		this._settings = settings_struct.toJSON();
		settings_struct.observe((e) => {
			for (const key of e.keysChanged) {
				//@ts-expect-error; it's ok to assign non setting values. Maybe in the future we can add schema validation
				this._settings[key] = deck.get('settings').get(key);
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

	get settings(): DeckSettings {
		return this._settings;
	}

	public set_settings(new_settings: Partial<DeckSettings>) {
		const settings_struct = this.deck_struct.get('settings');
		for (const [key, value] of typedEntries(new_settings)) {
			settings_struct.set(key, value ?? null);
		}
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
