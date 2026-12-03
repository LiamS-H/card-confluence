import type { JSONError } from './errors';

type Prim = string | number | boolean | null;

/** Runtime shape of a schema. Use `SchemaFor<T>` to constrain one to a TS type. */
export type Schema = { nullable?: boolean; optional?: boolean } & (
	| { type: 'string' | 'number' | 'boolean' | 'null' }
	| { type: 'array'; items: Schema }
	| { type: 'object'; properties: { [k: string]: Schema } }
	| { enum: readonly Prim[] }
);

// prettier-ignore
type NodeFor<T> =
  [T] extends [string]  ? (string  extends T ? { type: 'string' }  : { enum: readonly T[] }) :
  [T] extends [number]  ? (number  extends T ? { type: 'number' }  : { enum: readonly T[] }) :
  [T] extends [boolean] ? (boolean extends T ? { type: 'boolean' } : { enum: readonly T[] }) :
  [T] extends [readonly (infer E)[]] ? { type: 'array'; items: SchemaFor<E> } :
  [T] extends [object] ? {
    type: 'object';
    properties: {
      [K in keyof T]-?: SchemaFor<Exclude<T[K], undefined>> &
        ({} extends Pick<T, K> ? { optional: true } : { optional?: false });
    };
  } :
  never;

/**
 * A schema that only type-checks if it describes exactly `T`:
 * - `nullable: true` iff `null` is in the type
 * - `optional: true` iff the key is optional (`?:`) on the parent object
 * - every key of `T` must be listed in `properties`, with no extras
 * - literal unions become `{ enum: [...] }`
 */
export type SchemaFor<T> = (null extends T ? { nullable: true } : { nullable?: false }) &
	NodeFor<Exclude<T, null | undefined>>;

function check(v: unknown, s: Schema, path: string, errors: string[]): void {
	if (v === null && s.nullable) return;

	if ('enum' in s) {
		if (!s.enum.includes(v as Prim))
			errors.push(`${path}: expected one of ${JSON.stringify(s.enum)}`);
		return;
	}

	switch (s.type) {
		case 'string':
		case 'number':
		case 'boolean':
			if (typeof v !== s.type) errors.push(`${path}: expected ${s.type}`);
			return;
		case 'null':
			if (v !== null) errors.push(`${path}: expected null`);
			return;
		case 'array':
			if (!Array.isArray(v)) return void errors.push(`${path}: expected array`);
			v.forEach((item, i) => check(item, s.items, `${path}[${i}]`, errors));
			return;
		case 'object': {
			if (typeof v !== 'object' || v === null || Array.isArray(v))
				return void errors.push(`${path}: expected object`);
			const obj = v as Record<string, unknown>;
			for (const [key, sub] of Object.entries(s.properties)) {
				if (obj[key] === undefined) {
					if (!sub.optional) errors.push(`${path}.${key}: missing`);
				} else {
					check(obj[key], sub, `${path}.${key}`, errors);
				}
			}
			return;
		}
	}
}

// ---- usage ----
// type User = { id: number; name: string; nickname?: string | null; role: 'admin' | 'user' };
// const [user, err] = typedJSONParse<User>(text, {
//   type: 'object',
//   properties: {
//     id: { type: 'number' },
//     name: { type: 'string' },
//     nickname: { type: 'string', nullable: true, optional: true }, // may be null, may be missing
//     role: { enum: ['admin', 'user'] },
//   },
// });
export function typedJSONParse<T>(
	text: string,
	schema: SchemaFor<T>
): [T, null] | [null, JSONError] {
	let data: unknown;
	try {
		data = JSON.parse(text);
	} catch (e) {
		if (e instanceof SyntaxError) {
			return [null, { type: 'json_malformed', message: e.message, cause: e }];
		}
		return [
			null,
			{ type: 'json_malformed', message: `JSON Error: ${JSON.stringify(e)}`, cause: e }
		];
	}
	const errors: string[] = [];
	check(data, schema as Schema, '$', errors);
	if (errors.length === 0) return [data as T, null];
	return [
		null,
		{ type: 'json_schema', message: `JSON Error: data doesn't match schema`, errors, cause: null }
	];
}
