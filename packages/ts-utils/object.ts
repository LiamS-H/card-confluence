export type DeepPartial<T> = {
	[P in keyof T]?: DeepPartial<T[P]>;
};

export function deepAssign(target: any, source: any) {
	for (const key in source) {
		if (source[key] && typeof source[key] === 'object' && !Array.isArray(source[key])) {
			if (!target[key]) target[key] = {};
			deepAssign(target[key], source[key]);
		} else {
			target[key] = source[key];
		}
	}
}
export function typedEntries<T extends object>(o: T) {
	return Object.entries(o) as [keyof T, T[keyof T]][];
}
