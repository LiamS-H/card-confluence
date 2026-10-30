import {
	type Base,
	type DeckState,
	type MoveOp,
	type Op,
	type StackCounts,
	type Zone,
	type ZoneCounts,
	DEFAULT_VKEY,
	EMPTY_BASE,
	compareOps,
	parseBase,
	parseOp,
	variantKey
} from './schema';

export const FOLD_VERSION = 1;

export function isValid(op: Op, base: Base): boolean {
	return op.lc > base.cutoffLc && op.seen >= base.cutoffLc;
}

/** Parse + validate every entry of the ops map. */
export function readOps(entries: Iterable<[string, unknown]>): { ops: Op[]; garbage: string[] } {
	const ops: Op[] = [];
	const garbage: string[] = [];
	for (const [key, raw] of entries) {
		const op = parseOp(raw);
		if (op && op.id === key) ops.push(op);
		else garbage.push(key);
	}
	return { ops, garbage };
}

export function pickBase(values: Iterable<unknown>): Base {
	let best: Base = EMPTY_BASE;
	for (const raw of values) {
		const b = parseBase(raw);
		if (b && (best === EMPTY_BASE || b.epoch > best.epoch)) best = b;
	}
	return best;
}

const bump = (c: ZoneCounts, z: Zone, d: number) => {
	c[z] = (c[z] ?? 0) + d;
};

function cloneState(s: DeckState): DeckState {
	const out: DeckState = {};
	for (const [card, stacks] of Object.entries(s)) {
		out[card] = {};
		for (const [vk, zones] of Object.entries(stacks)) out[card][vk] = { ...zones };
	}
	return out;
}

function prune(s: DeckState): DeckState {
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

/**
 * Which stacks an UNPINNED move draws from, in order: the default stack first, then the rest by key.
 * Returns [variantKey, amount] pieces totalling min(need, copies in src).
 */
export function resolveSources(
	stacks: StackCounts | undefined,
	src: Zone,
	need: number
): [string, number][] {
	const keys = Object.keys(stacks ?? {}).sort((a, b) =>
		a === b ? 0 : a === DEFAULT_VKEY ? -1 : b === DEFAULT_VKEY ? 1 : a < b ? -1 : 1
	);
	const out: [string, number][] = [];
	for (const vk of keys) {
		if (need <= 0) break;
		const take = Math.min(need, stacks![vk][src] ?? 0);
		if (take > 0) {
			out.push([vk, take]);
			need -= take;
		}
	}
	return out;
}

const cell = (s: DeckState, card: string, vk: string): ZoneCounts => ((s[card] ??= {})[vk] ??= {});

/** ops must be SORTED */
export function derive_state(base: Base, ops: Iterable<Op>): DeckState {
	const byId = new Map<string, Op>();
	for (const op of ops) if (isValid(op, base)) byId.set(op.id, op);
	const sorted = [...byId.values()].sort(compareOps);

	const state = cloneState(base.counts);
	const grants = new Map<string, { op: MoveOp; vk: string; dvk: string; remaining: number }[]>();

	for (const op of sorted) {
		const vk = variantKey(op.v);

		if (op.t === 'add') {
			bump(cell(state, op.card, vk), op.zone, op.n);
			continue;
		}

		if (op.any) {
			const stacks = (state[op.card] ??= {});
			const pieces = new Map<string, number>();
			let need = op.n;
			for (const [pvk, take] of resolveSources(stacks, op.src, need)) {
				bump(cell(state, op.card, pvk), op.src, -take);
				bump(cell(state, op.card, pvk), op.dest, take);
				pieces.set(pvk, (pieces.get(pvk) ?? 0) + take);
				need -= take;
			}
			for (const g of grants.get(op.card) ?? []) {
				if (need === 0) break;
				if (g.op.src !== op.src || g.op.lc <= op.seen) continue;
				const gc = cell(state, op.card, g.dvk);
				const take = Math.min(need, g.remaining, gc[g.op.dest] ?? 0);
				if (take <= 0) continue;
				bump(gc, g.op.dest, -take);
				bump(gc, op.dest, take); // stolen copies keep the variant they currently have
				g.remaining -= take;
				need -= take;
				pieces.set(g.dvk, (pieces.get(g.dvk) ?? 0) + take);
			}
			let list = grants.get(op.card);
			if (!list && pieces.size) grants.set(op.card, (list = []));
			for (const [pvk, take] of pieces) list!.push({ op, vk: pvk, dvk: pvk, remaining: take });
			continue;
		}

		const dvk = op.dv ? variantKey(op.dv) : vk;
		const from = cell(state, op.card, vk);
		const to = cell(state, op.card, dvk);

		let need = op.n;
		let applied = Math.min(need, from[op.src] ?? 0);
		bump(from, op.src, -applied);
		bump(to, op.dest, applied);
		need -= applied;

		if (need > 0) {
			for (const g of grants.get(op.card) ?? []) {
				if (need === 0) break;
				if (g.vk !== vk || g.op.src !== op.src || g.op.lc <= op.seen) continue;
				const gc = cell(state, op.card, g.dvk);
				const take = Math.min(need, g.remaining, gc[g.op.dest] ?? 0);
				if (take <= 0) continue;
				bump(gc, g.op.dest, -take);
				bump(to, op.dest, take);
				g.remaining -= take;
				need -= take;
				applied += take;
			}
		}

		if (applied > 0) {
			let list = grants.get(op.card);
			if (!list) grants.set(op.card, (list = []));
			list.push({ op, vk, dvk, remaining: applied });
		}
	}
	return prune(state);
}
