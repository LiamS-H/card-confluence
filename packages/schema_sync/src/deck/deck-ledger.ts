import * as Y from 'yjs';
import {
	compareOps,
	indexOp,
	inverse,
	normalizeVariant,
	parseVariantKey,
	variantKey,
	type Op,
	type Base,
	type CardRef,
	type DeckState,
	type Intent,
	type Variant,
	type ZoneCounts,
	parseOp
} from './schema';
import type { DeckStruct } from '../decks';
import { derive_state, isValid, pickBase, resolveSources } from './fold';

export const FOLD_VERSION = 1;
export const SCHEMA_VERSION = 1;
const LOCAL_ORIGIN = 'deck-ledger-local';

export type DeckZone = 'mainboard' | 'sideboard' | 'considering' | 'commander';
export type Zone = DeckZone | 'removed';

export interface TransactionField {
	oracle_id: string;
	zones: string[];
}

export interface LedgerConfig {
	/** When touched is null the state is brand new */
	onUpdate?: (new_state: DeckState, touched: TransactionField[] | null) => void;
	/** Gets called when invalid ops are discovered which are older than the current base
	 *  Contains the full list of invalids each time. */
	onInvalid?: (invalid: Map<string, Op>) => void;
}

export class DeckLedger {
	private clock = 0;
	private undoStack: { fwd: Intent; inv: Intent[] }[] = [];
	private redoStack: { fwd: Intent; inv: Intent[] }[] = [];

	private readOnly: boolean;

	private base!: Base;

	/** A sorted list of operations used to calculate the current state */
	private processed_ops: Op[] = [];
	private processed_state!: DeckState;

	constructor(
		readonly y_deck: DeckStruct,
		private doc: Y.Doc,
		readonly replicaId: string,
		private config: LedgerConfig = {}
	) {
		for (const raw of this.y_deck.get('ops').values()) {
			const op = parseOp(raw);
			if (op) this.clock = Math.max(this.clock, op.lc);
		}
		this.y_deck.get('ops').observe((ev) => {
			const new_ops = [];
			for (const [key, ch] of ev.changes.keys) {
				if (ch.action === 'delete') continue;
				const op = parseOp(this.y_deck.get('ops').get(key));
				if (op) {
					this.clock = Math.max(this.clock, op.lc);
					new_ops.push(op);
				}
			}
			this.evaluate_transaction(new_ops);
		});

		this.y_deck.get('bases').observe(() => {
			this.evaluate_base();
		});
		this.evaluate_base();

		const fv = this.y_deck.get('foldVersion');
		this.readOnly = typeof fv === 'number' && fv > FOLD_VERSION;
		if (!this.readOnly && fv === undefined) {
			this.doc.transact(() => {
				this.y_deck.set('foldVersion', FOLD_VERSION);
				this.y_deck.set('schemaVersion', SCHEMA_VERSION);
			}, LOCAL_ORIGIN);
		}
	}

	// wraps state derivation to also check for ops which are before the base
	/** ops must be SORTED ! */
	private derive_state(ops: Iterable<Op>) {
		this.processed_state = derive_state(this.base, ops);
		const invalid_ops = new Map();
		for (const op of ops) {
			// TODO: Check if the op was authored by this client
			if (!isValid(op, this.base)) {
				invalid_ops.set(op.id, op);
			}
		}
		this.config.onInvalid?.(invalid_ops);
	}

	private evaluate_transaction(new_ops: Op[]) {
		if (new_ops.length === 0) return;
		const touched: Map<string, TransactionField> = new Map();
		// TODO: we could prune touched even further by comparing state before and after;
		// TODO: we could check for conflicts and otherwise just apply the ops in order - check might be just as slow as this though
		// A function which can take a ledger and a new transaction and decide if that new transaction conflicts, or if applying it now out of order would just be fine.
		for (const new_op of new_ops) {
			touched.set(new_op.card, { oracle_id: new_op.card, zones: [] });
		}

		new_ops.sort(compareOps);
		const first = new_ops[0];

		const new_after_index = indexOp(this.processed_ops, first);
		let index = new_after_index;
		let insertion_index = 0;

		while (insertion_index < new_ops.length) {
			const new_op = new_ops[insertion_index];

			if (
				index >= this.processed_ops.length ||
				compareOps(new_op, this.processed_ops[index]) <= 0
			) {
				this.processed_ops.splice(index, 0, new_op);
				insertion_index++;
			}
			index++;
		}

		for (let i = new_after_index; i < this.processed_ops.length; i++) {
			const op = this.processed_ops[i];
			const touch = touched.get(op.card);
			if (!touch) continue;
			if (op.t === 'add') {
				if (!touch.zones.includes(op.zone)) {
					touch.zones.push(op.zone);
				}
				continue;
			}
			if (op.t === 'move') {
				if (!touch.zones.includes(op.dest)) {
					touch.zones.push(op.dest);
				}

				if (!touch.zones.includes(op.src)) {
					touch.zones.push(op.src);
				}
				continue;
			}
		}
		this.derive_state(this.processed_ops);
		this.config.onUpdate?.(this.processed_state, Array.from(touched.values()));
	}

	private evaluate_base() {
		const epoch = this.base ? this.base.epoch : null;
		const base = pickBase(this.y_deck.get('bases').values());
		if (base.epoch === epoch) {
			return;
		}
		this.clock = Math.max(this.clock, base.cutoffLc);
		this.base = base;

		this.processed_ops = Array.from(this.y_deck.get('ops').values());
		this.processed_ops.sort(compareOps);
		const new_state = derive_state(base, this.processed_ops);
		this.processed_state = new_state;
		this.config.onUpdate?.(new_state, null);
	}

	undo(): boolean {
		const e = this.undoStack.pop();
		if (!e) return false;
		for (const i of e.inv) this.append(i);
		this.redoStack.push(e);
		return true;
	}

	redo(): boolean {
		const e = this.redoStack.pop();
		if (!e) return false;
		this.append(e.fwd);
		this.undoStack.push(e);
		return true;
	}

	private commitAny(card: string, src: Zone, dest: Zone, n: number): void {
		const inv: Intent[] = resolveSources(this.processed_state[card], src, n).map(([vk, take]) => ({
			t: 'move',
			card,
			v: parseVariantKey(vk) ?? {},
			src: dest,
			dest: src,
			n: take
		}));
		const fwd: Intent = { t: 'move', card, src, dest, any: true, n };
		this.append(fwd);
		this.undoStack.push({ fwd, inv });
		this.redoStack.length = 0;
	}

	addCards(ref: CardRef, zone: DeckZone, n: number): void {
		this.commit({ t: 'add', card: ref.card, v: ref.variant, zone, n });
	}

	moveAny(card: string, src: Zone, dest: Zone, n: number): void {
		if (src === dest) throw new Error('src and dest are the same zone');
		this.commitAny(card, src, dest, n);
	}

	moveCards(ref: CardRef, src: Zone, dest: Zone, n: number, to?: Variant): void {
		const from = variantKey(ref.variant);
		const dvk = to ? variantKey(to) : from;
		if (src === dest && dvk === from) throw new Error('nothing to change');
		const have = this.zones(ref)[src] ?? 0;
		if (have < n) throw new RangeError(`Only ${have} in ${src}`);
		this.commit({ t: 'move', card: ref.card, v: ref.variant, src, dest, dv: to, n });
	}

	removeCards(ref: CardRef, zone: DeckZone, n: number): void {
		this.moveCards(ref, zone, 'removed', n);
	}

	zones(ref: CardRef): ZoneCounts {
		return { ...(this.processed_state[ref.card]?.[variantKey(ref.variant)] ?? {}) };
	}

	private commit(i: Intent): void {
		this.append(i);
		this.undoStack.push({ fwd: i, inv: [inverse(i)] });
		this.redoStack.length = 0;
	}

	private append(i: Intent): void {
		this.assertWritable();
		const seen = Math.max(this.clock, this.base.cutoffLc);
		const lc = seen + 1;
		this.clock = lc;
		const id = crypto.randomUUID();
		const b = { id, r: this.replicaId, lc, seen, at: Date.now(), card: i.card, n: i.n };

		const v = normalizeVariant(i.v);
		const vPart = Object.keys(v).length ? { v } : {};
		let op: Op;
		if (i.t === 'add') {
			op = { ...b, t: 'add', zone: i.zone, ...vPart };
		} else {
			if (i.any) {
				op = { ...b, t: 'move', src: i.src, dest: i.dest, any: true };
				this.doc.transact(() => this.y_deck.get('ops').set(id, op), LOCAL_ORIGIN);
				return;
			}
			const dv = i.dv ? normalizeVariant(i.dv) : undefined;
			const dvPart = dv && variantKey(dv) !== variantKey(v) ? { dv } : {};
			op = { ...b, t: 'move', src: i.src, dest: i.dest, ...vPart, ...dvPart };
		}
		this.doc.transact(() => this.y_deck.get('ops').set(id, op), LOCAL_ORIGIN);
	}

	private assertWritable(): void {
		if (this.readOnly) throw new Error('Deck was written by a newer app version; update to edit');
	}

	reissue(dropped: Op[]): number {
		let done = 0;
		for (const op of [...dropped].sort((a, b) => a.lc - b.lc)) {
			if (op.t === 'add') {
				this.commit({ t: 'add', card: op.card, v: op.v, zone: op.zone, n: op.n });
				done++;
			} else if (op.any) {
				// could potentially check if the move is still legal, if there are enough cards remaining.
				this.commitAny(op.card, op.src, op.dest, op.n);
				done++;
			} else {
				const n = Math.min(op.n, this.zones({ card: op.card, variant: op.v })[op.src] ?? 0);
				if (n > 0) {
					this.commit({
						t: 'move',
						card: op.card,
						v: op.v,
						src: op.src,
						dest: op.dest,
						dv: op.dv,
						n
					});
					done++;
				}
			}
		}
		return done;
	}
}

export function isLocalOrigin(origin: unknown): boolean {
	return origin === LOCAL_ORIGIN;
}
