import * as Y from 'yjs';

// TODO, add maxcopiesStrict. to disable basics and singleton-breakers (for tainted pact)
export type FormatOverrides = {
	commander: boolean | undefined;
	maxcopies: number | null | undefined;
	sideboard: boolean | undefined;
	mindeck: number | undefined;
	maxdeck: number | null | undefined;
	maxsideboard: number | null | undefined;
};

// null = no max
export type FormatDetails = {
	commander: boolean;
	commander_query?: string | undefined;
	maxcopies: number | null;
	sideboard: boolean;
	mindeck: number | null;
	maxdeck: number | null;
	maxsideboard: number;
	legality_query: string;
};

export interface FormatOverridesStruct extends Y.Map<any> {
	get(key: 'commander'): boolean | undefined;
	get(key: 'maxcopies'): number | null | undefined;
	get(key: 'sideboard'): boolean | undefined;
	get(key: 'mindeck'): number | undefined;
	get(key: 'maxdeck'): number | null | undefined;
	get(key: 'maxsideboard'): number | null | undefined;

	toJSON: () => FormatOverrides;
}

export function createFormatOverrides(settings?: FormatOverrides): FormatOverridesStruct {
	const out = new Y.Map<any>() as FormatOverridesStruct;
	out.set('commander', settings?.commander);
	out.set('maxcopies', settings?.maxcopies);
	out.set('sideboard', settings?.sideboard);
	out.set('mindeck', settings?.mindeck);
	out.set('maxdeck', settings?.maxdeck);
	out.set('maxsideboard', settings?.maxsideboard);

	return out;
}
