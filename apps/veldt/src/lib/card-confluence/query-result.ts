import type { Print } from '@card-confluence/wasm-browser';
import type { QueryResultRow } from './client.svelte';
import { uuid_key, uuid_to_string } from '$lib/utils/uuid';

export function match_print(result: QueryResultRow, print_id: Print['scryfall_id']): boolean {
	const match_key = uuid_key(print_id);

	for (let i = 0; i < result.matched_prints.length; i += 16) {
		const key = uuid_key(result.matched_prints.subarray(i, i + 16));
		if (key === match_key) return true;
	}
	return false;
}

export class QueryResultArrayBufferView {
	private recordCount: number;
	private offsets: Uint32Array<ArrayBufferLike>;
	private oracles: Uint8Array<ArrayBufferLike>;
	private oracleView: DataView;
	private matches: Uint8Array<ArrayBufferLike>;
	public buffer: ArrayBuffer;

	get length() {
		return this.recordCount;
	}

	map<R>(callback: (i: QueryResultRow) => R): R[] {
		const out: R[] = [];
		for (let i = 0; i < this.recordCount; i++) {
			out.push(callback(this.at(i)));
		}
		return out;
	}

	at(index: number) {
		const oracle_id = this.oracles.subarray(index * 16, (index + 1) * 16);
		const matchStartIndex = this.offsets[index];
		const matchEndIndex = this.offsets[index + 1];

		const matched_prints = this.matches.subarray(matchStartIndex * 16, matchEndIndex * 16);

		return { oracle_id, matched_prints };
	}

	print_at(index: number, sub_index: number): Uint8Array {
		const matchStartIndex = this.offsets[index];
		const matchEndIndex = this.offsets[index + 1];
		const p = matchStartIndex + sub_index;
		if (sub_index < 0 || p >= matchEndIndex) {
			throw new RangeError(`print ${sub_index} out of range for record ${index}`);
		}
		return this.matches.subarray(p * 16, (p + 1) * 16);
	}

	/** true if the oracle at byte offset `o` is strictly less than the target words */
	private lessAt(o: number, t0: number, t1: number, t2: number, t3: number): boolean {
		const ids = this.oracleView;
		const a = ids.getUint32(o);
		if (a !== t0) return a < t0;
		const b = ids.getUint32(o + 4);
		if (b !== t1) return b < t1;
		const c = ids.getUint32(o + 8);
		if (c !== t2) return c < t2;
		return ids.getUint32(o + 12) < t3;
	}

	private eqAt(o: number, t0: number, t1: number, t2: number, t3: number): boolean {
		const ids = this.oracleView;
		return (
			ids.getUint32(o) === t0 &&
			ids.getUint32(o + 4) === t1 &&
			ids.getUint32(o + 8) === t2 &&
			ids.getUint32(o + 12) === t3
		);
	}

	/** results must be sorted byte-lexicographically (order:uuid). */
	has_oracle(target: Uint8Array): boolean {
		const ids = this.oracleView;

		// target as 4 big-endian words, no allocation
		const t0 = ((target[0] << 24) | (target[1] << 16) | (target[2] << 8) | target[3]) >>> 0;
		const t1 = ((target[4] << 24) | (target[5] << 16) | (target[6] << 8) | target[7]) >>> 0;
		const t2 = ((target[8] << 24) | (target[9] << 16) | (target[10] << 8) | target[11]) >>> 0;
		const t3 = ((target[12] << 24) | (target[13] << 16) | (target[14] << 8) | target[15]) >>> 0;

		let low = 0;
		let high = this.recordCount - 1;
		while (low <= high) {
			const mid = (low + high) >>> 1;
			const o = mid << 4;

			const a = ids.getUint32(o);
			if (t0 !== a) {
				if (t0 < a) high = mid - 1;
				else low = mid + 1;
				continue;
			}
			const b = ids.getUint32(o + 4);
			if (t1 !== b) {
				if (t1 < b) high = mid - 1;
				else low = mid + 1;
				continue;
			}
			const c = ids.getUint32(o + 8);
			if (t2 !== c) {
				if (t2 < c) high = mid - 1;
				else low = mid + 1;
				continue;
			}
			const d = ids.getUint32(o + 12);
			if (t3 === d) return true;
			if (t3 < d) high = mid - 1;
			else low = mid + 1;
		}
		return false;
	}

	/**
	 * Batch lookup, targets in ANY order (independent binary searches).
	 * `targets` is packed 16-byte uuids. Returns out[k] = 1 if targets[k] is present.
	 *  results must be sorted byte-leciographically (order:uuid)
	 */
	has_many(targets: Uint8Array, out?: Uint8Array): Uint8Array {
		const m = targets.length >>> 4;
		out ??= new Uint8Array(m);
		const n = this.recordCount;
		const tv = new DataView(targets.buffer, targets.byteOffset, m << 4);

		for (let k = 0; k < m; k++) {
			const to = k << 4;
			const t0 = tv.getUint32(to);
			const t1 = tv.getUint32(to + 4);
			const t2 = tv.getUint32(to + 8);
			const t3 = tv.getUint32(to + 12);

			let lo = 0;
			let hi = n;
			while (lo < hi) {
				const mid = (lo + hi) >>> 1;
				if (this.lessAt(mid << 4, t0, t1, t2, t3)) lo = mid + 1;
				else hi = mid;
			}
			out[k] = lo < n && this.eqAt(lo << 4, t0, t1, t2, t3) ? 1 : 0;
		}
		return out;
	}

	/**
	 * Batch lookup for targets that are SORTED ascending, byte-lexicographically.
	 * Each target gallops forward from where the previous one ended, so total
	 * cost is O(m log(n/m)). Returns out[k] = 1 if targets[k] is present.
	 * results must be sorted byte-leciographically (order:uuid)
	 * use when targets is a meaningfull fraction of result size
	 */
	has_many_sorted(targets: Uint8Array, out?: Uint8Array): Uint8Array {
		const m = targets.length >>> 4;
		out ??= new Uint8Array(m);
		const n = this.recordCount;
		const tv = new DataView(targets.buffer, targets.byteOffset, m << 4);

		let lo = 0;
		for (let k = 0; k < m; k++) {
			const to = k << 4;
			const t0 = tv.getUint32(to);
			const t1 = tv.getUint32(to + 4);
			const t2 = tv.getUint32(to + 8);
			const t3 = tv.getUint32(to + 12);

			let hi = lo;
			let step = 1;
			while (hi < n && this.lessAt(hi << 4, t0, t1, t2, t3)) {
				lo = hi + 1;
				hi = lo + step;
				step <<= 1;
			}
			if (hi > n) hi = n;

			while (lo < hi) {
				const mid = (lo + hi) >>> 1;
				if (this.lessAt(mid << 4, t0, t1, t2, t3)) lo = mid + 1;
				else hi = mid;
			}
			out[k] = lo < n && this.eqAt(lo << 4, t0, t1, t2, t3) ? 1 : 0;
		}
		return out;
	}

	constructor(_buffer: Uint8Array<ArrayBuffer>) {
		const buffer = _buffer.buffer;
		const base = _buffer.byteOffset;
		if (base & 3) {
			throw new RangeError('QueryResultArrayBufferView: buffer byteOffset must be 4-byte aligned');
		}
		this.buffer = buffer;
		this.recordCount = new Uint32Array(buffer, base, 1)[0];
		this.offsets = new Uint32Array(buffer, base + 4, this.recordCount + 1);
		const oracleStart = base + 4 + (this.recordCount + 1) * 4;
		this.oracles = new Uint8Array(buffer, oracleStart, this.recordCount * 16);
		this.oracleView = new DataView(buffer, oracleStart, this.recordCount * 16);
		const matchStart = oracleStart + this.recordCount * 16;
		this.matches = new Uint8Array(buffer, matchStart, base + _buffer.byteLength - matchStart);
	}
}
