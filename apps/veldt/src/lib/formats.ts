import type { FormatOverrides, FormatDetails } from '@repo/schema-sync';
import type { Branded } from '@repo/ts-utils/branded';
import Fuse from 'fuse.js';

export type Format = Branded<string, 'format'>;

export interface FormatDef {
	id: string;
	name: string;
	/** only things that normalize differently from `name` (see `norm`) */
	aliases?: string[];
	details: FormatDetails;
}

export const default_format_details: FormatDetails = {
	commander: false,
	maxcopies: 4,
	sideboard: true,
	mindeck: 60,
	maxdeck: null,
	maxsideboard: 15,
	legality_query: ''
};

// the common case: 60-card constructed with a legality filter
const constructed = (id: string, extra: Partial<FormatDetails> = {}): FormatDetails => ({
	...default_format_details,
	legality_query: `f:${id}`,
	...extra
});

export const formats: FormatDef[] = [
	{
		id: 'commander',
		name: 'Commander',
		aliases: ['edh'],
		details: {
			commander: true,
			commander_query: 'is:commander',
			maxcopies: 1,
			sideboard: false,
			mindeck: 99,
			maxdeck: 99,
			maxsideboard: 0,
			legality_query: 'game:paper f:commander -t:stickers -t:attraction'
		}
	},
	{ id: 'standard', name: 'Standard', aliases: ['t2', 'type 2'], details: constructed('standard') },
	{ id: 'modern', name: 'Modern', details: constructed('modern') },
	{ id: 'pioneer', name: 'Pioneer', details: constructed('pioneer') },
	{ id: 'legacy', name: 'Legacy', aliases: ['type 1.5'], details: constructed('legacy') },
	{ id: 'vintage', name: 'Vintage', aliases: ['type 1'], details: constructed('vintage') },
	{ id: 'pauper', name: 'Pauper', details: constructed('pauper') },
	{ id: 'premodern', name: 'Premodern', details: constructed('premodern') },
	{
		id: 'tiny_leaders',
		name: 'Tiny Leaders',
		aliases: ['tinyleader', 'tiny'],
		details: {
			commander: true,
			commander_query: 'is:commander mv<=3',
			maxcopies: 1,
			sideboard: true,
			mindeck: 50,
			maxdeck: 50,
			maxsideboard: 10,
			legality_query: 'f:tinyleaders'
		}
	},
	{
		id: 'canadian_highlander',
		name: 'Canadian Highlander',
		aliases: ['canlander'],
		details: constructed('canadianhighlander', {
			maxcopies: 1,
			sideboard: false,
			mindeck: 100,
			maxsideboard: 0
		})
	},
	{
		id: 'limited',
		name: 'Limited',
		aliases: ['draft', 'sealed', 'cube', 'booster draft'],
		details: {
			...default_format_details,
			maxcopies: null,
			mindeck: 40,
			maxsideboard: null as any,
			legality_query: ''
		}
	}
];

export const format_details: Record<string, FormatDetails> = Object.fromEntries(
	formats.map((f) => [f.id, f.details])
);

function norm(s: string) {
	return s
		.toLowerCase()
		.replace(/[_\-]+/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

// searchable copy of each format: normalized text for matching, def attached for display
interface IndexEntry {
	def: FormatDef;
	name: string; // normalized
	aliases: string[]; // normalized, same order as def.aliases
}

const index: IndexEntry[] = formats.map((def) => ({
	def,
	name: norm(def.name),
	aliases: (def.aliases ?? []).map(norm)
}));

const fuse = new Fuse(index, {
	keys: [
		{ name: 'name', weight: 2 },
		{ name: 'aliases', weight: 1 }
	],
	includeMatches: true,
	threshold: 0.4,
	ignoreLocation: true,
	minMatchCharLength: 2
});

export interface FormatSuggestion {
	def: FormatDef;
	match?: string;
}

export interface FormatSuggestions {
	suggestions: FormatSuggestion[];
	confident: FormatDef | null; // null when there isn't consensous
}

const texts_of = (e: IndexEntry) => [
	{ text: e.name, label: e.def.name },
	...e.aliases.map((text, i) => ({ text, label: e.def.aliases![i] }))
];

export function suggest_formats(input: string): FormatSuggestions {
	const q = norm(input);
	if (!q) {
		return {
			suggestions: formats.map((def) => ({ def, label: def.name })),
			confident: null
		};
	}

	// 1. fuzzy candidates from fuse, remembering which text fuse matched on
	const found = new Map<string, { entry: IndexEntry; fuse_label: string }>();
	for (const r of fuse.search(q)) {
		const entry = r.item;
		const name_hit = r.matches?.some((m) => m.key === 'name');
		const alias_hit = r.matches?.find((m) => m.key === 'aliases');
		const alias_i = alias_hit?.value ? entry.aliases.indexOf(alias_hit.value) : -1;
		const fuse_label = !name_hit && alias_i >= 0 ? entry.def.aliases![alias_i] : entry.def.name;
		found.set(entry.def.id, { entry, fuse_label });
	}

	// 2. fuse's minMatchCharLength drops 1-char queries, so make sure plain prefix hits are
	//    always present even if fuse missed them
	for (const entry of index) {
		if (found.has(entry.def.id)) continue;
		if (texts_of(entry).some((t) => t.text.startsWith(q))) {
			found.set(entry.def.id, { entry, fuse_label: entry.def.name });
		}
	}

	// 3. POST-SORT (tune me)
	//    Fuse's own order doesn't guarantee that "mo" puts Modern above Premodern, so we bucket:
	//      0 = exact text match, 1 = starts-with match, 2 = everything else (fuzzy / substring)
	//    Array.sort is stable, so inside a bucket fuse's relevance order is preserved.
	//    Ideas to fiddle with: add a bucket for word-prefix ("high" -> Canadian Highlander),
	//    sort alias-only matches below name matches, or weight buckets by fuse score.
	const ranked = [...found.values()].map(({ entry, fuse_label }) => {
		const texts = texts_of(entry);
		const exact = texts.find((t) => t.text === q);
		const prefix = texts.find((t) => t.text.startsWith(q));
		const bucket = exact ? 0 : prefix ? 1 : 2;
		// prefer showing the text that actually earned the bucket
		const match = (exact ?? prefix)?.label ?? fuse_label;
		return { def: entry.def, match, bucket };
	});
	ranked.sort((a, b) => a.bucket - b.bucket);

	const suggestions: FormatSuggestion[] = ranked.map(({ def, match }) => ({ def, match }));

	// "what to show" is fuzzy, "what to auto-select" is strict:
	// exact hit, or the only prefix hit (and at least 2 chars typed)
	const exacts = ranked.filter((r) => r.bucket === 0);
	const prefixes = ranked.filter((r) => r.bucket === 1);
	const confident =
		exacts[0]?.def ?? (q.length >= 2 && prefixes.length === 1 ? prefixes[0].def : null);

	return { suggestions, confident };
}

export function resolveFormat(input: string): FormatDef | undefined {
	const q = norm(input);
	if (!q) return undefined;
	return index.find((e) => e.name === q || e.aliases.includes(q))?.def;
}

export function get_format_details(format_id?: string | null): FormatDetails {
	if (!format_id) return default_format_details;
	return resolveFormat(format_id)?.details ?? default_format_details;
}

export function get_cannonical_format_name(format_string: string): Format | null {
	return (resolveFormat(format_string)?.id as Format) ?? null;
}

export function get_settings_from_format(format: Format | string): FormatDetails | null {
	const details = resolveFormat(format)?.details;
	return details ? { ...details } : null;
}

export function combine_format_details(
	base: FormatDetails,
	overrides?: FormatOverrides | null
): FormatDetails {
	if (!overrides) return { ...base };
	const set = Object.fromEntries(Object.entries(overrides).filter(([, v]) => v !== undefined));
	const merged = { ...base, ...set };
	if ('maxsideboard' in set) merged.maxsideboard = overrides.maxsideboard ?? 0;
	return merged;
}
