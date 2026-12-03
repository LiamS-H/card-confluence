import { test, expect } from 'bun:test';
import * as Y from 'yjs';
import {
	DeckLedger,
	derive_state,
	readOps,
	truncate,
	parseOp,
	parseVariantKey,
	variantKey,
	normalizeVariant,
	cardCount,
	pickBase,
	EMPTY_BASE,
	FOLD_VERSION,
	type CardRef,
	type Zone,
	type Op,
	type LedgerConfig,
	type DeckState
} from './index';
import { createDeck, getDecksRoot, type DeckStruct } from '../decks';

const assert = {
	equal: (actual: unknown, expected: unknown) => expect(actual).toBe(expected),
	deepEqual: (actual: unknown, expected: unknown) => expect(actual).toEqual(expected),
	ok: (value: unknown) => expect(value).toBeTruthy(),
	throws: (fn: () => unknown) => expect(fn).toThrow()
};

const sync = (...docs: Y.Doc[]) => {
	for (let pass = 0; pass < 2; pass++)
		for (const a of docs)
			for (const b of docs) if (a !== b) Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
};

const seedDoc = new Y.Doc();
createDeck(getDecksRoot(seedDoc), 'd1');
const seedUpdate = Y.encodeStateAsUpdate(seedDoc);

const mk = (r: string, config: LedgerConfig = {}) => {
	const doc = new Y.Doc();
	Y.applyUpdate(doc, seedUpdate);
	const deck = getDecksRoot(doc).get('d1')!;
	let invalids = new Map<string, Op>();
	const l = new DeckLedger(deck, doc, r, {
		...config,
		onInvalid: (inv) => {
			invalids = inv;
			config.onInvalid?.(inv);
		}
	});
	return {
		doc,
		deck,
		l,
		get invalids() {
			return invalids;
		}
	};
};

const BOLT: CardRef = { card: 'bolt' };
const FOIL: CardRef = { card: 'bolt', variant: { finish: 'foil' } };
const P1: CardRef = { card: 'bolt', variant: { printing: 'abc-1' } };
const P1FOIL: CardRef = { card: 'bolt', variant: { printing: 'abc-1', finish: 'foil' } };

// ---------------------------------------------------------------- baseline semantics (default variant)

test('both remove 1 of 4 -> 2', () => {
	const A = mk('a'),
		B = mk('b');
	A.l.addCards(BOLT, 'mainboard', 4);
	sync(A.doc, B.doc);
	A.l.removeCards(BOLT, 'mainboard', 1);
	B.l.removeCards(BOLT, 'mainboard', 1);
	sync(A.doc, B.doc);
	assert.equal(A.l.zones(BOLT).mainboard, 2);
	assert.deepEqual(A.l.deck_state, B.l.deck_state);
});

test('both move 1 of 4 to side -> 2/2', () => {
	const A = mk('a'),
		B = mk('b');
	A.l.addCards(BOLT, 'mainboard', 4);
	sync(A.doc, B.doc);
	A.l.moveCards(BOLT, 'mainboard', 'sideboard', 1);
	B.l.moveCards(BOLT, 'mainboard', 'sideboard', 1);
	sync(A.doc, B.doc);
	assert.deepEqual(A.l.zones(BOLT), { mainboard: 2, sideboard: 2 });
});

test('last copy to different zones: LWW, no duplicate, replicas agree', () => {
	const A = mk('a'),
		B = mk('b');
	A.l.addCards(BOLT, 'mainboard', 1);
	sync(A.doc, B.doc);
	A.l.moveCards(BOLT, 'mainboard', 'sideboard', 1);
	B.l.moveCards(BOLT, 'mainboard', 'considering', 1);
	sync(A.doc, B.doc);
	assert.deepEqual(A.l.zones(BOLT), { considering: 1 });
	assert.deepEqual(A.l.deck_state, B.l.deck_state);
});

test('last copy: remove vs move is the same LWW; observed moves are not conflicts', () => {
	const A = mk('a'),
		B = mk('b');
	A.l.addCards(BOLT, 'mainboard', 1);
	sync(A.doc, B.doc);
	A.l.removeCards(BOLT, 'mainboard', 1);
	B.l.moveCards(BOLT, 'mainboard', 'sideboard', 1);
	sync(A.doc, B.doc);
	assert.deepEqual(A.l.zones(BOLT), { sideboard: 1 });
	B.l.moveCards(BOLT, 'sideboard', 'considering', 1);
	sync(A.doc, B.doc);
	assert.deepEqual(A.l.zones(BOLT), { considering: 1 });
});

test('concurrent first-time adds of an unseen card sum', () => {
	const A = mk('a'),
		B = mk('b');
	A.l.addCards({ card: 'ring' }, 'mainboard', 3);
	B.l.addCards({ card: 'ring' }, 'mainboard', 1);
	sync(A.doc, B.doc);
	assert.equal(A.l.zones({ card: 'ring' }).mainboard, 4);
});

// ---------------------------------------------------------------- variants

test('variants are independent stacks: each can lose its "last copy" without conflict', () => {
	const A = mk('a'),
		B = mk('b');
	A.l.addCards(BOLT, 'mainboard', 1);
	A.l.addCards(FOIL, 'mainboard', 1);
	sync(A.doc, B.doc);
	A.l.removeCards(BOLT, 'mainboard', 1); // last nonfoil
	B.l.moveCards(FOIL, 'mainboard', 'sideboard', 1); // last foil
	sync(A.doc, B.doc);
	assert.deepEqual(A.l.zones(BOLT), { removed: 1 });
	assert.deepEqual(A.l.zones(FOIL), { sideboard: 1 });
	assert.equal(cardCount(A.l.deck_state, 'bolt').total, 1);
	assert.deepEqual(A.l.deck_state, B.l.deck_state);
});

test('explicit defaults are the same stack as omitted fields', () => {
	const A = mk('a');
	A.l.addCards({ card: 'bolt', variant: { finish: 'nonfoil' } }, 'mainboard', 1);
	A.l.addCards(BOLT, 'mainboard', 1);
	assert.deepEqual(A.l.zones(BOLT), { mainboard: 2 });
	assert.deepEqual(Object.keys(A.l.deck_state['bolt'] ?? {}), ['~']);
});

test('variant change is one op: foil swap sums, and conflicts LWW against a zone move of the same cell', () => {
	const A = mk('a'),
		B = mk('b');
	A.l.addCards(BOLT, 'mainboard', 4);
	sync(A.doc, B.doc);
	A.l.moveCards(BOLT, 'mainboard', 'mainboard', 1, { finish: 'foil' });
	B.l.moveCards(BOLT, 'mainboard', 'mainboard', 1, { finish: 'foil' });
	sync(A.doc, B.doc);
	assert.deepEqual(A.l.zones(BOLT), { mainboard: 2 });
	assert.deepEqual(A.l.zones(FOIL), { mainboard: 2 });

	const C = mk('c'),
		D = mk('d');
	C.l.addCards(BOLT, 'mainboard', 1);
	sync(C.doc, D.doc);
	C.l.moveCards(BOLT, 'mainboard', 'mainboard', 1, { finish: 'foil' }); // c
	D.l.moveCards(BOLT, 'mainboard', 'sideboard', 1);
	sync(C.doc, D.doc); // d sorts later and wins
	assert.deepEqual(C.l.zones(BOLT), { sideboard: 1 });
	assert.deepEqual(C.l.zones(FOIL), {});
	assert.equal(cardCount(C.l.deck_state, 'bolt').total, 1);
	assert.deepEqual(C.l.deck_state, D.l.deck_state);
});

test('printing swap + undo restores the exact stacks', () => {
	const A = mk('a');
	A.l.addCards(P1, 'mainboard', 2);
	A.l.moveCards(P1, 'mainboard', 'mainboard', 1, { printing: 'abc-2', finish: 'etched' });
	assert.deepEqual(A.l.zones(P1), { mainboard: 1 });
	assert.deepEqual(A.l.zones({ card: 'bolt', variant: { printing: 'abc-2', finish: 'etched' } }), {
		mainboard: 1
	});
	A.l.undo();
	assert.deepEqual(A.l.zones(P1), { mainboard: 2 });
	assert.deepEqual(A.l.deck_state['bolt'], { 'printing=abc-1': { mainboard: 2 } });
	A.l.redo();
	A.l.undo();
	A.l.undo();
	assert.deepEqual(A.l.zones(P1), { removed: 2 });
});

test('moving a default-variant copy INTO another variant and back (undo with default dest)', () => {
	const A = mk('a');
	A.l.addCards(P1FOIL, 'mainboard', 1);
	A.l.moveCards(P1FOIL, 'mainboard', 'mainboard', 1, {}); // back to default stack
	assert.deepEqual(A.l.zones(BOLT), { mainboard: 1 });
	A.l.undo();
	assert.deepEqual(A.l.zones(P1FOIL), { mainboard: 1 });
	assert.deepEqual(A.l.zones(BOLT), {});
});

test('variant key canonical form, parsing, and op validation', () => {
	assert.equal(variantKey(), '~');
	assert.equal(variantKey({ finish: 'foil', printing: 'x1' }), 'printing=x1|finish=foil');
	assert.deepEqual(parseVariantKey('printing=x1|finish=foil'), { printing: 'x1', finish: 'foil' });
	assert.equal(parseVariantKey('finish=foil|printing=x1'), null); // non-canonical order
	assert.equal(parseVariantKey('finish=nonfoil'), null); // default must be omitted
	assert.throws(() => normalizeVariant({ foo: 'x' } as never));
	const base = { id: 'o1', r: 'a', lc: 2, seen: 1, at: 1, card: 'c', n: 1 };
	assert.ok(parseOp({ ...base, t: 'add', zone: 'mainboard', v: { finish: 'foil' } }));
	assert.equal(parseOp({ ...base, t: 'add', zone: 'mainboard', v: { condition: 'nm' } }), null);
	assert.equal(parseOp({ ...base, t: 'move', src: 'mainboard', dest: 'mainboard' }), null);
	assert.ok(
		parseOp({ ...base, t: 'move', src: 'mainboard', dest: 'mainboard', dv: { finish: 'foil' } })
	);
});

// ---------------------------------------------------------------- unpinned moves

test('unpinned: two concurrent "remove one Bolt, any" take one copy each (no stack collision)', () => {
	const A = mk('a'),
		B = mk('b');
	A.l.addCards(BOLT, 'mainboard', 1);
	A.l.addCards(FOIL, 'mainboard', 1);
	sync(A.doc, B.doc);
	A.l.moveAny('bolt', 'mainboard', 'removed', 1);
	B.l.moveAny('bolt', 'mainboard', 'removed', 1);
	sync(A.doc, B.doc);
	assert.equal(cardCount(A.l.deck_state, 'bolt').mainboard, 0);
	assert.equal(cardCount(A.l.deck_state, 'bolt').removed, 2);
	assert.deepEqual(A.l.zones(BOLT), { removed: 1 });
	assert.deepEqual(A.l.zones(FOIL), { removed: 1 });
	assert.deepEqual(A.l.deck_state, B.l.deck_state);
});

test('unpinned: resolution order is default stack, then by key; copies keep their variant', () => {
	const A = mk('a');
	A.l.addCards(BOLT, 'mainboard', 1);
	A.l.addCards(FOIL, 'mainboard', 2);
	A.l.addCards(P1, 'mainboard', 1);
	A.l.moveAny('bolt', 'mainboard', 'sideboard', 2); // default (1) + one 'finish=foil'
	assert.deepEqual(A.l.zones(BOLT), { sideboard: 1 });
	assert.deepEqual(A.l.zones(FOIL), { mainboard: 1, sideboard: 1 });
	assert.deepEqual(A.l.zones(P1), { mainboard: 1 });
	A.l.moveAny('bolt', 'mainboard', 'sideboard', 2); // rest of foil, then 'printing=abc-1'
	assert.deepEqual(A.l.zones(FOIL), { sideboard: 2 });
	assert.deepEqual(A.l.zones(P1), { sideboard: 1 });
});

test('unpinned: shortfall in TOTAL is LWW; last copy removed twice is removed once', () => {
	const A = mk('a'),
		B = mk('b');
	A.l.addCards(FOIL, 'mainboard', 1);
	sync(A.doc, B.doc);
	A.l.moveAny('bolt', 'mainboard', 'removed', 1);
	B.l.moveAny('bolt', 'mainboard', 'removed', 1);
	sync(A.doc, B.doc);
	assert.deepEqual(A.l.zones(FOIL), { removed: 1 });
	assert.deepEqual(A.l.deck_state, B.l.deck_state);

	const C = mk('c'),
		D = mk('d');
	C.l.addCards(FOIL, 'mainboard', 1);
	sync(C.doc, D.doc);
	C.l.moveAny('bolt', 'mainboard', 'removed', 1); // c
	D.l.moveCards(FOIL, 'mainboard', 'sideboard', 1); // d (later) wins, pinned vs unpinned
	sync(C.doc, D.doc);
	assert.deepEqual(C.l.zones(FOIL), { sideboard: 1 });
	assert.deepEqual(C.l.deck_state, D.l.deck_state);
});

test('unpinned vs pinned variant change of the last copy: one outcome, total conserved, both orders', () => {
	for (const [x, y] of [
		['a', 'b'],
		['b', 'a']
	]) {
		const X = mk(x),
			Y_ = mk(y);
		X.l.addCards(BOLT, 'mainboard', 1);
		sync(X.doc, Y_.doc);
		X.l.moveAny('bolt', 'mainboard', 'removed', 1);
		Y_.l.moveCards(BOLT, 'mainboard', 'mainboard', 1, { finish: 'foil' });
		sync(X.doc, Y_.doc);
		assert.deepEqual(X.l.deck_state, Y_.l.deck_state);
		const sum = Object.values(X.l.deck_state['bolt'] ?? {}).reduce(
			(s, z) => s + Object.values(z).reduce((a, b) => a + (b ?? 0), 0),
			0
		);
		assert.equal(sum, 1);
	}
});

test('unpinned undo restores the exact variants it drew from; redo re-resolves', () => {
	const A = mk('a');
	A.l.addCards(BOLT, 'mainboard', 1);
	A.l.addCards(FOIL, 'mainboard', 1);
	A.l.addCards(P1, 'mainboard', 1);
	const before = structuredClone(A.l.deck_state);
	A.l.moveAny('bolt', 'mainboard', 'removed', 2);
	assert.equal(cardCount(A.l.deck_state, 'bolt').mainboard, 1);
	A.l.undo();
	assert.deepEqual(A.l.deck_state, before);
	A.l.redo();
	assert.equal(cardCount(A.l.deck_state, 'bolt').mainboard, 1);
	assert.equal(cardCount(A.l.deck_state, 'bolt').removed, 2);
});

test('unpinned op validation and guards', () => {
	const base = { id: 'o1', r: 'a', lc: 2, seen: 1, at: 1, card: 'c', n: 1 };
	assert.ok(parseOp({ ...base, t: 'move', src: 'mainboard', dest: 'removed', any: true }));
	assert.equal(
		parseOp({
			...base,
			t: 'move',
			src: 'mainboard',
			dest: 'removed',
			any: true,
			v: { finish: 'foil' }
		}),
		null
	);
	assert.equal(
		parseOp({ ...base, t: 'move', src: 'mainboard', dest: 'mainboard', any: true }),
		null
	);
	assert.equal(parseOp({ ...base, t: 'add', zone: 'mainboard', any: true }), null);
	const A = mk('a');
	A.l.addCards(BOLT, 'mainboard', 1);
	assert.throws(() => A.l.moveAny('bolt', 'mainboard', 'mainboard', 1));
});

test('unpinned reissue after truncation re-resolves against current state', () => {
	const S = mk('server'),
		A = mk('a'),
		B = mk('b');
	const all = [S.doc, A.doc, B.doc];
	A.l.addCards(BOLT, 'mainboard', 2);
	A.l.addCards(FOIL, 'mainboard', 2);
	sync(...all);
	B.l.moveAny('bolt', 'mainboard', 'removed', 2); // offline
	for (let i = 0; i < 30; i++) {
		A.l.addCards({ card: 'filler' }, 'mainboard', 1);
		sync(S.doc, A.doc);
	}
	truncate(S.deck, { max: 20, keep: 10 });
	sync(...all);
	const dropped = Array.from(B.invalids.values());
	assert.equal(dropped.length, 1);
	assert.equal(B.l.reissue(dropped), 1);
	sync(...all);
	assert.equal(cardCount(S.l.deck_state, 'bolt').removed, 2);
	assert.equal(cardCount(S.l.deck_state, 'bolt').mainboard, 2);
	assert.deepEqual(A.l.deck_state, S.l.deck_state);
});

// ---------------------------------------------------------------- callbacks (onUpdate & onInvalid)

test('onUpdate triggers on changes with touched cards and zones', () => {
	const updates: { state: DeckState; touched: unknown }[] = [];
	const A = mk('a', {
		onUpdate: (state, touched) => {
			updates.push({ state, touched });
		}
	});
	// Initial evaluation on construction fires once with touched === null
	assert.equal(updates.length, 1);
	assert.equal(updates[0].touched, null);

	A.l.addCards(BOLT, 'mainboard', 2);
	assert.equal(updates.length, 2);
	assert.deepEqual(updates[1].touched, [{ oracle_id: 'bolt', zones: ['mainboard'] }]);
});

// ---------------------------------------------------------------- undo / convergence / truncation

test('undo/redo on default stack', () => {
	const l = mk('a').l;
	l.addCards(BOLT, 'mainboard', 2);
	l.moveCards(BOLT, 'mainboard', 'sideboard', 1);
	l.undo();
	assert.deepEqual(l.zones(BOLT), { mainboard: 2 });
	l.redo();
	assert.deepEqual(l.zones(BOLT), { mainboard: 1, sideboard: 1 });
	l.undo();
	l.undo();
	assert.deepEqual(l.zones(BOLT), { removed: 2 });
});

const REFS: CardRef[] = [BOLT, FOIL, P1, P1FOIL, { card: 'ring' }];
const ZS: Zone[] = ['mainboard', 'sideboard', 'considering', 'removed'];
const randomAction = (L: DeckLedger) => {
	const ref = REFS[Math.floor(Math.random() * REFS.length)];
	const src = ZS[Math.floor(Math.random() * 4)],
		dest = ZS[Math.floor(Math.random() * 4)];
	const have = L.zones(ref)[src] ?? 0,
		r = Math.random();
	if (r < 0.35 || have === 0) L.addCards(ref, 'mainboard', 1 + Math.floor(Math.random() * 3));
	else if (r < 0.6) {
		const to = REFS[Math.floor(Math.random() * REFS.length)];
		if (
			to.card === ref.card &&
			(src !== dest || JSON.stringify(to.variant) !== JSON.stringify(ref.variant))
		)
			L.moveCards(ref, src, dest, 1 + Math.floor(Math.random() * have), to.variant ?? {});
	} else if (r < 0.8 && src !== dest && cardCount(L.deck_state, ref.card)[src] > 0)
		L.moveAny(
			ref.card,
			src,
			dest,
			1 + Math.floor(Math.random() * cardCount(L.deck_state, ref.card)[src])
		);
	else if (src !== dest) L.moveCards(ref, src, dest, 1 + Math.floor(Math.random() * have));
};

test('applyOps converges under shuffled delivery with duplicates (variants + variant moves)', () => {
	const A = mk('a'),
		B = mk('b');
	A.l.addCards(BOLT, 'mainboard', 6);
	sync(A.doc, B.doc);
	A.l.moveCards(BOLT, 'mainboard', 'sideboard', 4, { finish: 'foil' });
	B.l.moveCards(BOLT, 'mainboard', 'considering', 4);
	A.l.removeCards(BOLT, 'mainboard', 1);
	B.l.addCards(P1, 'commander', 2);
	sync(A.doc, B.doc);
	const ops = readOps(A.deck.get('ops').entries()).ops;
	const want = derive_state(EMPTY_BASE, ops);
	for (let i = 0; i < 100; i++)
		assert.deepEqual(
			derive_state(
				EMPTY_BASE,
				[...ops, ...ops.slice(0, 2)].sort(() => Math.random() - 0.5)
			),
			want
		);
	assert.deepEqual(A.l.deck_state, want);
});

test('fuzz: replicas agree and totals are conserved with variant moves', () => {
	for (let t = 0; t < 150; t++) {
		const A = mk('a'),
			B = mk('b');
		A.l.addCards(BOLT, 'mainboard', 5);
		sync(A.doc, B.doc);
		for (const L of [A.l, B.l])
			for (let i = 0; i < 5; i++) {
				const ref = [BOLT, FOIL, P1][Math.floor(Math.random() * 3)];
				const src = ZS[Math.floor(Math.random() * 4)],
					dest = ZS[Math.floor(Math.random() * 4)];
				const to = [undefined, {}, { finish: 'foil' }, { printing: 'abc-1' }][
					Math.floor(Math.random() * 4)
				];
				if (Math.random() < 0.3 && src !== dest && cardCount(L.deck_state, 'bolt')[src] > 0) {
					L.moveAny(
						'bolt',
						src,
						dest,
						1 + Math.floor(Math.random() * cardCount(L.deck_state, 'bolt')[src])
					);
					continue;
				}
				const have = L.zones(ref)[src] ?? 0;
				if (have > 0 && !(src === dest && (!to || variantKey(to) === variantKey(ref.variant))))
					L.moveCards(ref, src, dest, 1 + Math.floor(Math.random() * have), to);
			}
		sync(A.doc, B.doc);
		assert.deepEqual(A.l.deck_state, B.l.deck_state);
		const sum = Object.values(A.l.deck_state['bolt'] ?? {}).reduce(
			(s, z) => s + Object.values(z).reduce((x, y) => x + (y ?? 0), 0),
			0
		);
		assert.equal(sum, 5);
		assert.ok(
			Object.values(A.l.deck_state['bolt'] ?? {}).every((z) =>
				Object.values(z).every((v) => (v ?? 0) > 0)
			)
		);
	}
});

test('truncation invariance for fully-synced histories with variants (fuzz)', () => {
	for (let t = 0; t < 25; t++) {
		const S = mk('server'),
			A = mk('a'),
			B = mk('b');
		const all = [S.doc, A.doc, B.doc];
		for (let i = 0; i < 60; i++) {
			sync(...all);
			randomAction(Math.random() < 0.5 ? A.l : B.l);
		}
		sync(...all);
		const before = structuredClone(S.l.deck_state);
		const res = truncate(S.deck, { max: 40, keep: 15 });
		assert.ok(res.truncated);
		assert.deepEqual(S.l.deck_state, before);
		sync(...all);
		assert.deepEqual(A.l.deck_state, before);
		assert.deepEqual(B.l.deck_state, before);
		assert.ok(S.deck.get('ops').size <= 40);
	}
});

test('stale offline edit (with variants) is dropped; folded edit accepted; reissue keeps the variant', () => {
	const S = mk('server'),
		A = mk('a'),
		B = mk('b');
	const all = [S.doc, A.doc, B.doc];
	A.l.addCards(P1FOIL, 'mainboard', 4);
	sync(...all);

	B.l.moveCards(P1FOIL, 'mainboard', 'sideboard', 1);
	sync(...all); // P: reaches server before truncation
	B.l.removeCards(P1FOIL, 'mainboard', 1); // X: offline, never synced
	for (let i = 0; i < 30; i++) {
		A.l.addCards({ card: 'filler' }, 'mainboard', 1);
		sync(S.doc, A.doc);
	}

	assert.ok(truncate(S.deck, { max: 20, keep: 10 }).truncated);
	sync(...all);
	assert.deepEqual(A.l.deck_state, S.l.deck_state);
	assert.deepEqual(B.l.deck_state, S.l.deck_state);
	assert.deepEqual(S.l.zones(P1FOIL), { mainboard: 3, sideboard: 1 });
	const dropped = Array.from(B.invalids.values());
	assert.equal(dropped.length, 1);
	assert.deepEqual(dropped[0].v, { printing: 'abc-1', finish: 'foil' });

	assert.equal(B.l.reissue(dropped), 1);
	sync(...all);
	assert.deepEqual(S.l.zones(P1FOIL), { mainboard: 2, sideboard: 1, removed: 1 });
	truncate(S.deck, { max: 20, keep: 10 });
	const currentBase = pickBase(S.deck.get('bases').values());
	assert.ok(readOps(S.deck.get('ops').entries()).ops.every((o) => o.lc > currentBase.cutoffLc));
});

test('new replica syncing a truncated doc issues valid ops (clock bump)', () => {
	const S = mk('server'),
		A = mk('a');
	for (let i = 0; i < 30; i++) A.l.addCards(FOIL, 'mainboard', 1);
	sync(S.doc, A.doc);
	truncate(S.deck, { max: 20, keep: 10 });
	sync(S.doc, A.doc);
	const C = mk('c');
	sync(S.doc, C.doc);
	const currentBase = pickBase(C.deck.get('bases').values());
	assert.ok(currentBase.cutoffLc > 0);
	C.l.addCards(FOIL, 'sideboard', 2);
	sync(S.doc, A.doc, C.doc);
	assert.equal(S.l.zones(FOIL).sideboard, 2);
	assert.equal(A.l.zones(FOIL).sideboard, 2);
	assert.equal(C.invalids.size, 0);
});

test('garbage ops/bases ignored; newer foldVersion makes the deck read-only', () => {
	const A = mk('a');
	A.l.addCards(BOLT, 'mainboard', 1);
	A.deck.get('ops').set('junk', { t: 'add', zone: 'nope' } as any);
	A.deck.get('ops').set('badvar', {
		id: 'badvar',
		r: 'a',
		lc: 9,
		seen: 1,
		at: 1,
		card: 'bolt',
		n: 1,
		t: 'add',
		zone: 'mainboard',
		v: { condition: 'nm' }
	} as any);
	assert.deepEqual(A.l.zones(BOLT), { mainboard: 1 });
	assert.equal(truncate(A.deck, { max: 5, keep: 2 }).pruned, 2);

	const BDoc = new Y.Doc();
	const BDeck = createDeck(getDecksRoot(BDoc), 'd-future');
	BDeck.set('foldVersion', FOLD_VERSION + 1);
	const futureLedger = new DeckLedger(BDeck, BDoc, 'b');
	assert.ok((futureLedger as any).readOnly);
	assert.throws(() => futureLedger.addCards(BOLT, 'mainboard', 1));
});
