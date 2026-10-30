export interface RelativeIndexable<T> {
	readonly length: number;
	at(index: number): T | undefined;
	map<R>(callback: (i: T) => R): R[];
}

export function isAllZeros(arr: Uint8Array): boolean {
	for (let i = 0; i < arr.length; i++) {
		if (arr[i] !== 0) return false;
	}
	return true;
}
