import * as Y from 'yjs';
import { FOLD_VERSION, derive_state, isValid, pickBase, readOps } from './fold';
import { type Base, DEFAULT_KEEP_OPS, DEFAULT_MAX_OPS, ORIGIN_SERVER, compareOps } from './schema';
import type { DeckStruct } from '../decks';

export interface TruncateOptions {
	/** Truncate when valid ops reach this many. */
	max?: number;
	/** Valid ops to keep after truncating (the cut lands on an lc boundary, so slightly fewer can remain). */
	keep?: number;
}

export interface TruncateResult {
	truncated: boolean;
	epoch: number;
	folded: number;
	/** Invalid/garbage ops deleted (stale authors, bad shapes). */
	pruned: number;
}

function getMaps(target: DeckStruct | Y.Doc): {
	doc: Y.Doc;
	opsMap: Y.Map<unknown>;
	basesMap: Y.Map<unknown>;
} {
	if (target instanceof Y.Doc) {
		return {
			doc: target,
			opsMap: target.getMap<unknown>('ops'),
			basesMap: target.getMap<unknown>('bases')
		};
	}
	const doc = target.doc;
	if (!doc) {
		throw new Error('DeckStruct must be attached to a Y.Doc');
	}
	return {
		doc,
		opsMap: target.get('ops') as unknown as Y.Map<unknown>,
		basesMap: target.get('bases') as unknown as Y.Map<unknown>
	};
}

export function truncate(target: DeckStruct | Y.Doc, opts: TruncateOptions = {}): TruncateResult {
	const max = opts.max ?? DEFAULT_MAX_OPS;
	const keep = opts.keep ?? DEFAULT_KEEP_OPS;
	if (!(Number.isInteger(keep) && keep >= 1 && keep < max))
		throw new RangeError('need 1 <= keep < max');

	const { doc, opsMap, basesMap } = getMaps(target);
	const base = pickBase(basesMap.values());
	const none = { truncated: false, epoch: base.epoch, folded: 0, pruned: 0 };
	if (base.foldVersion > FOLD_VERSION) return none; // newer protocol: do not touch

	const { ops, garbage } = readOps(opsMap.entries());
	const valid = ops.filter((op) => isValid(op, base));
	const dead = [...garbage, ...ops.filter((op) => !isValid(op, base)).map((op) => op.id)];

	if (valid.length < max) {
		if (dead.length === 0) return none;
		doc.transact(() => dead.forEach((k) => opsMap.delete(k)), ORIGIN_SERVER);
		return { ...none, pruned: dead.length };
	}

	valid.sort(compareOps);
	const cutoffLc = valid[valid.length - keep - 1].lc;
	const folded = valid.filter((op) => op.lc <= cutoffLc);

	const acks: Record<string, number> = { ...base.acks };
	for (const op of folded) acks[op.r] = Math.max(acks[op.r] ?? 0, op.lc);

	const next: Base = {
		epoch: base.epoch + 1,
		cutoffLc,
		foldVersion: FOLD_VERSION,
		counts: derive_state(base, folded),
		acks
	};

	doc.transact(() => {
		basesMap.set(String(next.epoch), next);
		for (const key of [...basesMap.keys()]) if (key !== String(next.epoch)) basesMap.delete(key);
		for (const op of folded) opsMap.delete(op.id);
		for (const k of dead) opsMap.delete(k);
	}, ORIGIN_SERVER);

	return { truncated: true, epoch: next.epoch, folded: folded.length, pruned: dead.length };
}

/**
 * Convenience for the server process: truncate (debounced) whenever ops change.
 * Returns a disposer.
 */
export function attachTruncator(
	target: DeckStruct | Y.Doc,
	opts: TruncateOptions = {},
	debounceMs = 250
): () => void {
	const { opsMap } = getMaps(target);
	let timer: ReturnType<typeof setTimeout> | undefined;
	const run = () => {
		timer = undefined;
		truncate(target, opts);
	};
	const onChange = () => {
		clearTimeout(timer);
		timer = setTimeout(run, debounceMs);
	};
	opsMap.observe(onChange);
	return () => {
		clearTimeout(timer);
		opsMap.unobserve(onChange);
	};
}
