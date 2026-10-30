import { FOLD_VERSION } from './fold';

export const SCHEMA_VERSION = 1;

export const ORIGIN_LOCAL = 'ledger:local';
export const ORIGIN_SERVER = 'ledger:server';
export const isLocalOrigin = (o: unknown): boolean => o === ORIGIN_LOCAL;

export const DEFAULT_MAX_OPS = 1000;
export const DEFAULT_KEEP_OPS = 900;

export type DeckZone = 'mainboard' | 'sideboard' | 'considering' | 'commander';

/** 'removed' is use for soft deleted removed cards*/
export type Zone = DeckZone | 'removed';

export const DECK_ZONES: readonly DeckZone[] = [
	'mainboard',
	'sideboard',
	'considering',
	'commander'
];
export const ALL_ZONES: readonly Zone[] = [...DECK_ZONES, 'removed'];

// Append new variant fields at the END.
/** canonical order inside a variant key. */
export const VARIANT_FIELDS = ['printing', 'finish'] as const;
export type VariantField = (typeof VARIANT_FIELDS)[number];

export type Variant = Partial<Record<VariantField, string>>;

export const VARIANT_DEFAULTS: Record<VariantField, string | undefined> = {
	printing: undefined,
	finish: 'nonfoil'
};
export const KNOWN_FINISHES = ['nonfoil', 'foil', 'etched'] as const;

export const DEFAULT_VKEY = '~';

/** Sparse: zones with 0 copies are omitted. */
export type ZoneCounts = Partial<Record<Zone, number>>;
/** variantKey -> zone counts. */
export type StackCounts = Record<string, ZoneCounts>;
/** oracle_id -> variantKey -> zone -> amount. */
export type DeckState = Record<string, StackCounts>;

export function cloneState(s: DeckState): DeckState {
	const out: DeckState = {};
	for (const [card, stacks] of Object.entries(s)) {
		out[card] = {};
		for (const [vk, zones] of Object.entries(stacks)) out[card][vk] = { ...zones };
	}
	return out;
}

export function prune(s: DeckState): DeckState {
	for (const card of Object.keys(s)) {
		for (const vk of Object.keys(s[card])) {
			const c = s[card][vk];
			for (const z of Object.keys(c) as Zone[]) if (!c[z]) delete c[z];
			if (Object.keys(c).length === 0) delete s[card][vk];
		}
		if (Object.keys(s[card]).length === 0) delete s[card];
	}
	return s;
}

export function printCount(state: DeckState, card: string, vkey: string, zone: Zone): number {
	return state[card]?.[vkey]?.[zone] ?? 0;
}

export function cardCount(state: DeckState, oracle_id: string): Record<Zone | 'total', number> {
	const stacks = state[oracle_id];
	let mainboard = 0,
		sideboard = 0,
		considering = 0,
		commander = 0,
		removed = 0;
	for (const zones of Object.values(stacks ?? {})) {
		mainboard += zones.mainboard ?? 0;
		sideboard += zones.sideboard ?? 0;
		considering += zones.considering ?? 0;
		commander += zones.commander ?? 0;
		removed += zones.removed ?? 0;
	}
	return {
		mainboard,
		sideboard,
		considering,
		commander,
		removed,
		total: mainboard + sideboard + considering + commander
	};
}

/** specifies card:oracle_id and optionally variant */
export interface CardRef {
	card: string;
	variant?: Variant | undefined;
}

interface OpBase {
	/** Unique yjs id for storing the entry */
	id: string;
	/** Replica id. Exactly one writer per id (per device, or per tab). */
	r: string;
	/** Lamport clock. Primary sort key. */
	lc: number;
	/** Highest lc this replica had observed when issuing. Always < lc. */
	seen: number;
	/** Wall clock. Informational only (history UI, stale prompts). */
	at: number;
	/** oracle_id */
	card: string;
	/** Positive integer */
	n: number;
	/** Source variant (add: the variant added). Omitted = all defaults. */
	v?: Variant;
}
export interface AddOp extends OpBase {
	t: 'add';
	zone: DeckZone;
}
export interface MoveOp extends OpBase {
	t: 'move';
	src: Zone;
	dest: Zone;
	/** Destination variant. Omitted = same as v. */
	dv?: Variant;
	any?: true;
}
export type Op = AddOp | MoveOp;

export type Intent =
	| { t: 'add'; card: string; v?: Variant | undefined; zone: DeckZone; n: number }
	| {
			t: 'move';
			card: string;
			v?: Variant | undefined;
			src: Zone;
			dest: Zone;
			dv?: Variant | undefined;
			any?: true;
			n: number;
	  };

export function inverse(i: Intent): Intent {
	if (i.t === 'move' && i.any)
		throw new Error('unpinned moves have no static inverse; see commitAny');
	if (i.t === 'add')
		return { t: 'move', card: i.card, v: i.v, src: i.zone, dest: 'removed', n: i.n };
	const from = i.v ?? {};
	const to = i.dv ?? from;
	return { t: 'move', card: i.card, v: to, src: i.dest, dest: i.src, dv: from, n: i.n };
}

/** Universal Op order. positive when first is after second */
export function compareOps(a: Op, b: Op): number {
	return (
		a.lc - b.lc || (a.r < b.r ? -1 : a.r > b.r ? 1 : 0) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
	);
}

export function indexOp(haystack: Op[], needle: Op): number {
	let l = 0;
	let r = haystack.length - 1;

	while (l <= r) {
		const mid = (l + r) >>> 1; // Bitwise shift for faster integer division
		const cmp = compareOps(haystack[mid], needle);

		if (cmp === 0) return mid;

		if (cmp < 0) {
			l = mid + 1;
		} else {
			r = mid - 1;
		}
	}

	// l will be length when op goes at end due to nature of bin search
	// and l will be 0 when op goes at beggining
	return l;
}

export interface Base {
	/** Monotonic Increasing. Supplied by server and unique
	 * Clients use the highest epoch present. The epoch is also the key for the base entry in yjs. */
	epoch: number;
	/** Every op with lc <= cutoffLc has been folded into counts`. */
	cutoffLc: number;
	foldVersion: number;
	counts: DeckState;
	/** replicaId -> max lc of that replica's ops folded so far (lets clients tell "folded" from "dropped"). */
	acks: Record<string, number>;
}

export const EMPTY_BASE: Base = Object.freeze({
	epoch: 0,
	cutoffLc: 0,
	foldVersion: FOLD_VERSION,
	counts: Object.freeze({}) as DeckState,
	acks: Object.freeze({}) as Record<string, number>
});

const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
export const isId = (v: unknown): v is string => typeof v === 'string' && ID_RE.test(v);
const isInt = (v: unknown, min: number): v is number =>
	typeof v === 'number' && Number.isInteger(v) && v >= min;
const isRecord = (v: unknown): v is Record<string, unknown> =>
	!!v && typeof v === 'object' && !Array.isArray(v);
export const isZone = (v: unknown): v is Zone =>
	typeof v === 'string' && (ALL_ZONES as readonly string[]).includes(v);
export const isDeckZone = (v: unknown): v is DeckZone =>
	typeof v === 'string' && (DECK_ZONES as readonly string[]).includes(v);

/** Strict check of a variant read from the doc. Unknown fields or bad values => invalid. */
export function validateVariant(v: unknown): Variant | null {
	if (!isRecord(v)) return null;
	for (const [k, val] of Object.entries(v))
		if (!(VARIANT_FIELDS as readonly string[]).includes(k) || !isId(val)) return null;
	return v as Variant;
}

/** Canonical form for writing: known fields only, defaults and undefined stripped. Throws on bad input. */
export function normalizeVariant(v?: Variant): Variant {
	const out: Variant = {};
	if (!v) return out;
	for (const k of Object.keys(v))
		if (!(VARIANT_FIELDS as readonly string[]).includes(k))
			throw new TypeError(`Unknown variant field: ${k}`);
	for (const f of VARIANT_FIELDS) {
		const val = v[f];
		if (val === undefined || val === VARIANT_DEFAULTS[f]) continue;
		if (!isId(val)) throw new TypeError(`Invalid ${f}: ${String(val)}`);
		out[f] = val;
	}
	return out;
}

/** e.g. 'printing=8f2a...|finish=foil', or '~' for the default stack. Input must be valid. */
export function variantKey(v?: Variant): string {
	const n = normalizeVariant(v);
	const parts = VARIANT_FIELDS.filter((f) => n[f] !== undefined).map((f) => `${f}=${n[f]}`);
	return parts.length ? parts.join('|') : DEFAULT_VKEY;
}

/** Inverse of variantKey; null unless the key is exactly canonical. */
export function parseVariantKey(key: string): Variant | null {
	if (key === DEFAULT_VKEY) return {};
	const out: Variant = {};
	let last = -1;
	for (const part of key.split('|')) {
		const [f, val, ...rest] = part.split('=');
		const i = (VARIANT_FIELDS as readonly string[]).indexOf(f);
		if (i <= last || rest.length || !isId(val) || val === VARIANT_DEFAULTS[VARIANT_FIELDS[i]])
			return null;
		out[VARIANT_FIELDS[i]] = val;
		last = i;
	}
	return out;
}

export function parseOp(v: unknown): Op | null {
	if (!isRecord(v)) return null;
	if (!isId(v.id) || !isId(v.r) || !isId(v.card)) return null;
	if (!isInt(v.lc, 1) || !isInt(v.seen, 0) || v.seen >= v.lc) return null;
	if (!isInt(v.n, 1) || !isInt(v.at, 0)) return null;
	if (v.v !== undefined && !validateVariant(v.v)) return null;
	if (v.t === 'add')
		return isDeckZone(v.zone) && v.dv === undefined && v.any === undefined
			? (v as unknown as Op)
			: null;
	if (v.t === 'move') {
		if (!isZone(v.src) || !isZone(v.dest)) return null;
		if (v.any !== undefined) {
			// unpinned: no variants allowed, and the zones must differ
			return v.any === true && v.v === undefined && v.dv === undefined && v.src !== v.dest
				? (v as unknown as Op)
				: null;
		}
		if (v.dv !== undefined && !validateVariant(v.dv)) return null;
		const sameCell =
			v.src === v.dest &&
			variantKey(v.v as Variant | undefined) === variantKey((v.dv ?? v.v) as Variant | undefined);
		return sameCell ? null : (v as unknown as Op);
	}
	return null;
}

export function parseBase(v: unknown): Base | null {
	if (!isRecord(v)) return null;
	if (!isInt(v.epoch, 0) || !isInt(v.cutoffLc, 0) || !isInt(v.foldVersion, 0)) return null;
	if (!isRecord(v.counts) || !isRecord(v.acks)) return null;
	for (const [card, stacks] of Object.entries(v.counts)) {
		if (!isId(card) || !isRecord(stacks)) return null;
		for (const [vk, zones] of Object.entries(stacks)) {
			if (parseVariantKey(vk) === null || !isRecord(zones)) return null;
			for (const [z, n] of Object.entries(zones)) if (!isZone(z) || !isInt(n, 1)) return null;
		}
	}
	for (const [r, lc] of Object.entries(v.acks)) if (!isId(r) || !isInt(lc, 0)) return null;
	return v as unknown as Base;
}
