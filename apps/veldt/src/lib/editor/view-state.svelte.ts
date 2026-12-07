/*  eslint-disable svelte/prefer-svelte-reactivity -- performant file with custom state management */
// TODO: This is a massive file, but with very coupled logic
import type { TagDocState, TagDocStateOnParsedCallback } from '$lib/editor/tag-doc.svelte';
import {
	type DeckLedger,
	type DeckState,
	type LedgerOnUpdateCallback,
	type TransactionField,
	type Zone
} from '@veldt/yjs-schema';

import type * as Veldt from 'codemirror-lang-veldt-deck';
import { untrack } from 'svelte';
import { SvelteMap } from 'svelte/reactivity';
import { string_to_uuid } from '@repo/ts-utils/uuid';
import { query_client, type QueryResponse } from '$lib/card-confluence/client.svelte';
import { typedEntries } from '@repo/ts-utils/object';

type Objects = TagDocState['parsed']['objects'];

export function flatten_group(
	group: Veldt.Group,
	objects: Objects,
	dependencies: Set<string>,
	visited_groups: Set<string>
) {
	for (const item_id of group.children) {
		const item = objects.get(item_id);
		if (!item || item.object === 'view') continue;

		if (item.object === 'tag') {
			dependencies.add(item_id);
		}
		if (item.object === 'group' && !visited_groups.has(item_id)) {
			visited_groups.add(item_id);
			flatten_group(item, objects, dependencies, visited_groups);
		}
	}
}

/** variant key -> count; */
type Stack = { [key: string]: number };

export type DeckUpdateEvent =
	| {
			type: 'new-ledger';
			state: DeckState;
	  }
	| {
			type: 'new-parse';
			parsed: Veldt.Deck;
			state: DeckState;
	  }
	| {
			type: 'tag-data';
			tag_ids: string[];
	  }
	| {
			type: 'ledger';
			state: DeckState;
			touched: TransactionField[];
	  };

type ViewUpdateEvent =
	| { type: 'parse'; parsed: Veldt.Deck }
	/** zone cards were rebuilt wholesale */
	| { type: 'reset' }
	/** only these cards changed in this zone; some may no longer be present in it */
	| { type: 'patch'; touched: SortedCards }
	| { type: 'tag-data'; tag_ids: string[] };

export interface NormalizedTag {
	object: 'tag';
	parsed: Veldt.Tag;
	// oracle_id -> stack, variant_key -> count
	cards: { [key: string]: Stack };
}

export interface NormalizedUnionTag {
	object: 'union';
	parsed: Veldt.Group;
	view_tag_ids: string[];
	// oracle_id -> stack, variant_key -> count
	cards: { [key: string]: Stack };
}

export interface NormalizedExclusionTag {
	object: 'exclusion';
	parsed: Veldt.VirtualTag;
	view_tag_ids: string[];
	// oracle_id -> stack, variant_key -> count
	cards: { [key: string]: Stack };
}

export interface NormalizedGroup {
	object: 'group';
	parsed: Veldt.Group;
	children: string[];
}

export type NormalizedItem =
	NormalizedTag | NormalizedGroup | NormalizedUnionTag | NormalizedExclusionTag;

/** Stored a sorted array of card ids to check against tags for inclusion */
interface SortedCards {
	ids: string[];
	uuids: Uint8Array;
}

function sort_ids(ids: Iterable<string>): SortedCards {
	const valid: { id: string; uuid: Uint8Array }[] = [];
	for (const id of ids) {
		const uuid = string_to_uuid(id);
		if (uuid === null) continue;
		valid.push({ id, uuid });
	}
	valid.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));

	const uuids = new Uint8Array(valid.length * 16);
	for (let i = 0; i < valid.length; i++) {
		uuids.set(valid[i].uuid, i * 16);
	}
	return { ids: valid.map((v) => v.id), uuids };
}

function item_is_same(a: NormalizedItem, b: NormalizedItem): boolean {
	if (a.object !== b.object) return false;
	const object = a.object;
	switch (object) {
		case 'tag': {
			return a.parsed === (b as NormalizedTag).parsed;
		}
		case 'group': {
			return a.parsed === (b as NormalizedGroup).parsed;
		}
		case 'exclusion': {
			return a.view_tag_ids.join() === (b as NormalizedExclusionTag).view_tag_ids.join();
		}
		case 'union': {
			return a.view_tag_ids.join() === (b as NormalizedExclusionTag).view_tag_ids.join();
		}
		default: {
			const _: never = object;
			return _;
		}
	}
}

// The best field for creating a virtualized view might be an even more abstracted tree with just id and size
export class NormalizedView {
	/** UI components can granularly subscribe to a value in this map,
	 *  While consumers who want to create virtual views will listen to the entire map. */
	private items: Map<string, NormalizedItem> = new SvelteMap();

	get items_map() {
		return this.items;
	}

	public parsed: Veldt.View = $state() as Veldt.View;

	/** maps view_tag_id to a list of items which depend on it (from the Veldt doc)
	 *  updated each time item are created from parsed */
	private dependencies: Map<string, Set<string>> = new Map();

	constructor(
		private view_id: string,
		private parent: ViewStateInterface,
		private cards: ReadonlyMap<string, Stack>,
		private get_sorted: () => SortedCards,
		parsed: Veldt.View
	) {
		this.parsed = parsed;
	}

	public dispatch_update(event: ViewUpdateEvent) {
		switch (event.type) {
			case 'parse':
				this.on_parse(event.parsed);
				this.patch_items(this.items.keys(), this.get_sorted(), true);
				return;
			case 'reset':
				this.patch_items(this.items.keys(), this.get_sorted(), true);
				return;
			case 'patch': {
				this.patch_items(this.items.keys(), event.touched, false);
				return;
			}
			case 'tag-data': {
				const dependencies = new Set<string>();
				for (const tag_id of event.tag_ids) {
					if (this.items.has(tag_id)) dependencies.add(tag_id);
					for (const dependent of this.dependencies.get(tag_id) ?? []) dependencies.add(dependent);
				}
				if (dependencies.size === 0) return;
				this.patch_items(dependencies, this.get_sorted(), true);
				return;
			}
			default: {
				const _: never = event;
				return _;
			}
		}
	}

	private add_dependency(view_tag_id: string, item_id: string) {
		let set = this.dependencies.get(view_tag_id);
		if (!set) {
			set = new Set();
			this.dependencies.set(view_tag_id, set);
		}
		set.add(item_id);
	}

	/** Rebuilds structure from the parse, diffing against current items instead of clearing. */
	private on_parse(parsed: Veldt.Deck) {
		const view = parsed.objects.get(this.view_id) as Veldt.View | undefined;
		if (view) {
			this.parsed = view;
		}
		this.dependencies.clear();
		const next = new Map<string, NormalizedItem>();

		for (const item_id of view?.children ?? []) {
			const object = parsed.objects.get(item_id);
			if (!object || object.object === 'view') continue;
			if (object.object === 'tag') {
				next.set(item_id, { object: 'tag', parsed: object, cards: {} });
				continue;
			}
			if (object.object !== 'group') continue;

			const dependencies: Set<string> = new Set();
			const children: string[] = [];
			for (const sub_item_id of object.children) {
				const sub_item = parsed.objects.get(sub_item_id);
				if (!sub_item || sub_item.object === 'view') continue;

				if (sub_item.object === 'tag') {
					const new_tag: NormalizedTag = { object: 'tag', parsed: sub_item, cards: {} };
					next.set(sub_item_id, new_tag);
					children.push(sub_item_id);
					dependencies.add(sub_item_id);
				}
				if (sub_item.object === 'group') {
					const visited: Set<string> = new Set();
					const local_dependencies: Set<string> = new Set();
					flatten_group(sub_item, parsed.objects, local_dependencies, visited);
					const new_item: NormalizedUnionTag = {
						object: 'union',
						parsed: sub_item,
						view_tag_ids: Array.from(local_dependencies),
						cards: {}
					};
					next.set(sub_item_id, new_item);
					children.push(sub_item_id);
					for (const dependency of local_dependencies) {
						dependencies.add(dependency);
						this.add_dependency(dependency, sub_item_id);
					}
				}
			}

			next.set(item_id, { object: 'group', parsed: object, children });
			for (const dependency of dependencies) {
				this.add_dependency(dependency, item_id);
			}
		}

		if (view?.settings.showUnmatched) {
			const all = new Set<string>();
			for (const [id, item] of next) {
				if (item.object === 'tag') all.add(id);
				if (item.object === 'union') item.view_tag_ids.forEach((t) => all.add(t));
			}
			next.set(':unmatched:', {
				object: 'exclusion',
				parsed: { object: 'virtual-tag', label: 'unmatched', scope: null },
				view_tag_ids: [...all],
				cards: {}
			});
			for (const t of all) this.add_dependency(t, ':unmatched:');
		}

		for (const id of [...this.items.keys()]) {
			if (!next.has(id)) this.items.delete(id);
		}

		for (const [id, item] of next) {
			const previous = this.items.get(id);
			if (previous && item_is_same(previous, item)) continue;
			this.items.set(id, item);
		}
	}
	private tag_ids_of(
		id: string,
		item: NormalizedTag | NormalizedUnionTag | NormalizedExclusionTag
	) {
		return item.object === 'tag' ? [id] : item.view_tag_ids;
	}

	private patch_items(ids: Iterable<string>, sorted: SortedCards, full: boolean) {
		const changed = new Map<string, NormalizedTag | NormalizedUnionTag | NormalizedExclusionTag>();

		for (const id of ids) {
			const item = this.items.get(id);
			if (!item || item.object === 'group') continue;
			const tag_ids = this.tag_ids_of(id, item);
			const invert = item.object === 'exclusion';

			// If invert, we wait for all dependencies to populates. This may be the beavior we want across a zone, idk?/
			if (
				invert &&
				!tag_ids.every((t) => this.parent.get_view_tag(t).query.state.loading === false)
			) {
				if (full && Object.keys(item.cards).length) changed.set(id, { ...item, cards: {} });
				continue;
			}

			if (full) {
				changed.set(id, { ...item, cards: this.rebuild_cards(tag_ids, sorted, invert) });
			} else if (this.patch_cards(item.cards, tag_ids, sorted, invert)) {
				changed.set(id, { ...item });
			}
		}

		// plain groups only carry structure, so they just need a nudge when a dependency changed
		const notify = new Set<string>();
		for (const [id, item] of changed) {
			const tag_ids = this.tag_ids_of(id, item);
			for (const tag_id of tag_ids) {
				for (const dependent of this.dependencies.get(tag_id) ?? []) {
					if (this.items.get(dependent)?.object === 'group') notify.add(dependent);
				}
			}
		}

		for (const [id, item] of changed) {
			this.items.set(id, item);
		}
		for (const id of notify) {
			const group = this.items.get(id);
			if (group) this.items.set(id, { ...group } as NormalizedItem);
		}
	}

	/** One byte per sorted card: 1 if any of the tags include it. */
	private inclusion_of(tag_ids: string[], uuids: SortedCards['uuids']): Uint8Array {
		const out = new Uint8Array(uuids.length);
		for (const id of tag_ids) {
			const inc = this.parent.get_view_tag(id).hasManySorted(uuids);
			for (let i = 0; i < out.length; i++) out[i] |= inc[i];
		}
		return out;
	}

	/** Full path: build a fresh cards object. */
	private rebuild_cards(
		tag_ids: string[],
		sorted: SortedCards,
		invert = false
	): { [key: string]: Stack } {
		const inclusion = this.inclusion_of(tag_ids, sorted.uuids);

		const cards: { [key: string]: Stack } = {};
		for (let i = 0; i < sorted.ids.length; i++) {
			if (invert ? inclusion[i] : !inclusion[i]) continue;
			const id = sorted.ids[i];
			// sorted come from cards directly
			cards[id] = this.cards.get(id)!;
		}
		return cards;
	}

	private patch_cards(
		cards: { [key: string]: Stack },
		tag_ids: string[],
		sorted: SortedCards,
		invert = false
	): boolean {
		let dirty = false;
		const candidates: number[] = [];

		for (let i = 0; i < sorted.ids.length; i++) {
			const id = sorted.ids[i];
			const stack = this.cards.get(id);
			if (!stack) {
				if (id in cards) {
					delete cards[id];
					dirty = true;
				}
			} else if (id in cards) {
				if (cards[id] !== stack) {
					cards[id] = stack;
					dirty = true;
				}
			} else {
				candidates.push(i);
			}
		}
		if (candidates.length === 0) return dirty;

		const uuids = new Uint8Array(candidates.length * 16);
		for (let j = 0; j < candidates.length; j++) {
			const i = candidates[j];
			uuids.set(sorted.uuids.subarray(i * 16, i * 16 + 16), j * 16);
		}
		const inclusion = this.inclusion_of(tag_ids, uuids);
		for (let j = 0; j < candidates.length; j++) {
			if (invert ? inclusion[j] : !inclusion[j]) continue;
			const id = sorted.ids[candidates[j]];
			cards[id] = this.cards.get(id)!;
			dirty = true;
		}
		return dirty;
	}
}

export class ZoneViewer {
	/** plain maps: these are caches, the reactive surface is NormalizedView.items */
	private views: Map<string, NormalizedView> = new Map();
	private _zone_cards: Map<string, Stack> = new Map();
	/** rebuilt lazily, only when the key set of _zone_cards changes (not on count changes) */
	private _sorted: SortedCards | null = null;

	constructor(
		private zone: Zone,
		private parent: ViewStateInterface,
		private ledger: () => DeckLedger,
		private parsed: () => Veldt.Deck
	) {
		// a viewer created after the ledger/parse have loaded must start populated
		this.rebuild_zone_cards(this.ledger().deck_state);
		for (const view_id of this.parsed().views) {
			this.create_view(view_id, this.parsed().objects.get(view_id) as Veldt.View);
		}
	}

	/** Views are created eagerly on parse; this fallback should rarely run, and must not be
	 *  called from a $derived / template if it does (it writes state). */
	get_view(id: string): NormalizedView {
		const view = this.views.get(id);
		if (view) return view;
		return this.create_view(id, this.parsed().objects.get(id) as Veldt.View);
	}

	private create_view(id: string, parsed: Veldt.View): NormalizedView {
		const view = new NormalizedView(id, this.parent, this._zone_cards, () => this.sorted, parsed);
		view.dispatch_update({ type: 'parse', parsed: this.parsed() });
		this.views.set(id, view);
		return view;
	}

	private get sorted(): SortedCards {
		return (this._sorted ??= sort_ids(this._zone_cards.keys()));
	}

	/** this zone's stack for one card, or null if the card has nothing in this zone */
	private stack_for(entry: DeckState[string] | undefined): Stack | null {
		if (!entry) return null;
		const stack: Stack = {};
		let has_entries = false;
		for (const [variant_key, zones] of typedEntries(entry)) {
			const count = zones[this.zone];
			if (count) {
				stack[variant_key] = count;
				has_entries = true;
			}
		}
		return has_entries ? stack : null;
	}

	private rebuild_zone_cards(state: DeckState) {
		this._zone_cards.clear();
		for (const [oracle_id, entry] of typedEntries(state)) {
			const stack = this.stack_for(entry);
			if (stack) this._zone_cards.set(oracle_id, stack);
		}
		this._sorted = null;
	}

	public dispatch_update(event: DeckUpdateEvent) {
		let view_event: ViewUpdateEvent;

		switch (event.type) {
			case 'new-ledger':
				this.rebuild_zone_cards(event.state);
				view_event = { type: 'reset' };
				break;
			case 'ledger': {
				const touched = this.apply_ledger(event.state, event.touched);
				if (!touched) return; // nothing in this zone changed
				view_event = { type: 'patch', touched };
				break;
			}
			case 'new-parse':
				for (const view_id of [...this.views.keys()]) {
					if (!event.parsed.views.includes(view_id)) this.views.delete(view_id);
				}
				for (const view_id of event.parsed.views) {
					if (!this.views.has(view_id))
						this.create_view(view_id, this.parsed().objects.get(view_id) as Veldt.View);
				}
				view_event = { type: 'parse', parsed: event.parsed };
				break;
			case 'tag-data':
				view_event = event;
				break;
			default: {
				const _: never = event;
				return _;
			}
		}

		for (const view of this.views.values()) view.dispatch_update(view_event);
	}

	/** LedgerUpdate to SortedCards filtered by cards that should appear in this zone. */
	private apply_ledger(state: DeckState, touched: TransactionField[]): SortedCards | null {
		const ids = new Set<string>();
		let keys_changed = false;
		for (const { oracle_id, zones } of touched) {
			if (!zones.includes(this.zone)) continue;
			ids.add(oracle_id);
			const stack = this.stack_for(state[oracle_id]);
			if (stack) {
				if (!this._zone_cards.has(oracle_id)) keys_changed = true;
				this._zone_cards.set(oracle_id, stack);
			} else if (this._zone_cards.delete(oracle_id)) {
				keys_changed = true;
			}
		}
		if (ids.size === 0) return null;
		if (keys_changed) this._sorted = null;
		return sort_ids(ids);
	}

	public get zone_cards(): ReadonlyMap<string, Stack> {
		return this._zone_cards;
	}
}

// TODO: This needs a debounce
export class ViewTag {
	public cleanup: () => void;
	public _tag: Veldt.Tag = $state.raw() as Veldt.Tag;

	private response: QueryResponse = $derived(query_client.query_slot({ query: this.query_string }));

	private timeout: NodeJS.Timeout | undefined = undefined;

	constructor(
		/** the `scope:label` key from the parse */
		public id: string,
		tag: Veldt.Tag,
		private dispatch_update_callback: (event: DeckUpdateEvent) => void
	) {
		this._tag = tag;
		let first = true;
		this.cleanup = $effect.root(() => {
			$effect(() => {
				if (first) {
					first = false;
					query_client.request_query({ query: this.query_string });
					return;
				}
				clearTimeout(this.timeout);
				this.timeout = setTimeout(() => {
					query_client.request_query({ query: this.query_string });
				}, 500);
			});
			$effect(() => {
				query_client.track_invalidations();
				if (this.response.state.loading) return;
				if (this.response.state.error) return;
				untrack(() => this.dispatch_update_callback({ type: 'tag-data', tag_ids: [this.id] }));
			});
		});
	}

	get query_string() {
		return `(${this._tag.query}) order:uuid`;
	}

	get query() {
		return this.response;
	}

	get tag() {
		return this._tag;
	}

	update_tag(tag: Veldt.Tag) {
		this._tag = tag;
	}

	[Symbol.dispose]() {
		this.cleanup();
	}

	has(uuid: Uint8Array): boolean {
		if (this.response.state.loading || this.response.state.error) return false;
		return this.response.state.result.rows.has_oracle(uuid);
	}

	hasManySorted(uuids: Uint8Array): Uint8Array {
		if (this.response.state.loading || this.response.state.error) {
			return new Uint8Array((uuids.length / 16) | 0);
		}
		const out = this.response.state.result.rows.has_many_sorted(uuids);

		return out;
	}
}

export class ViewStateInterface {
	private zone_viewers: Map<Zone, ZoneViewer> = new Map();
	/** maps a tag's unique scope:id from parse -> a class to check card inclusion of tag.
	 *  Reactive so the card detail view can list tags; only written from handle_tag_doc_update. */
	private view_tags: Map<string, ViewTag> = new SvelteMap();

	constructor(
		private ledger: () => DeckLedger,
		private parsed: () => Veldt.Deck
	) {}

	public handle_ledger_update: LedgerOnUpdateCallback = (state, touched) => {
		if (touched !== null) {
			this.dispatch_update({ type: 'ledger', state, touched });
		} else {
			this.dispatch_update({ type: 'new-ledger', state });
		}
	};

	public handle_manual_tag_update(tag_ids: string[]) {
		this.dispatch_update({ type: 'tag-data', tag_ids });
	}

	public handle_tag_doc_update: TagDocStateOnParsedCallback = (deck) => {
		const seen = new Set<string>();
		for (const [key, tag] of deck.objects) {
			if (tag.object !== 'tag') continue;
			seen.add(key);
			const view_tag = this.view_tags.get(key);
			if (
				view_tag &&
				view_tag._tag.query === tag.query &&
				view_tag._tag.scope === tag.scope &&
				view_tag._tag.label === tag.label
			) {
				continue;
			}
			if (view_tag) {
				view_tag.update_tag(tag);
			} else {
				this.view_tags.set(key, new ViewTag(key, tag, (e) => this.dispatch_update(e)));
			}
		}
		for (const [key, view_tag] of [...this.view_tags]) {
			if (seen.has(key)) continue;
			view_tag.cleanup();
			this.view_tags.delete(key);
		}

		this.dispatch_update({ type: 'new-parse', parsed: deck, state: this.ledger().deck_state });
	};

	private dispatch_update(event: DeckUpdateEvent) {
		untrack(() => {
			for (const viewer of this.zone_viewers.values()) {
				viewer.dispatch_update(event);
			}
		});
	}

	public get_zone_viewer(zone: Zone): ZoneViewer {
		const viewer = this.zone_viewers.get(zone);
		if (viewer) return viewer;
		const new_viewer = new ZoneViewer(zone, this, this.ledger, this.parsed);
		this.zone_viewers.set(zone, new_viewer);
		return new_viewer;
	}

	public get_view_tag(id: string): ViewTag {
		const view_tag = this.view_tags.get(id);
		if (!view_tag) {
			throw Error(`unknown tag passed to get_view_tag id:${id} (has the tag doc been parsed?)`);
		}
		return view_tag;
	}
}
