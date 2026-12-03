import { typedEntries } from '@repo/ts-utils/object';
import {
	type DeckZone,
	type Zone,
	type DeckState,
	cardCount,
	type Variant,
	variantKey,
	type LedgerOnUpdateCallback,
	DeckLedger
} from '@veldt/yjs-schema';

export class DeckCardInterface {
	private state: DeckState = $state({});

	constructor(private ledger: () => DeckLedger) {}

	// maybe should be renamed
	get_card_counts(oracle_id: string): Record<Zone | 'total', number> {
		return cardCount(this.state, oracle_id);
	}

	// This will collect specific print variant
	get_variant_counts(oracle_id: string, variant: Variant, zone: Zone): number {
		const vkey = variantKey(variant);
		return this.state[oracle_id]?.[vkey]?.[zone] ?? 0;
	}

	public handle_ledger_update: LedgerOnUpdateCallback = (new_state, touched) => {
		if (touched === null) {
			this.state = new_state;
			return;
		}

		for (const { oracle_id, zones } of touched) {
			const entry = this.state[oracle_id];
			if (!entry) {
				this.state[oracle_id] = new_state[oracle_id];
				continue;
			}
			for (const [key, _] of typedEntries(entry)) {
				for (const zone of zones) {
					this.state[oracle_id][key][zone] = new_state[oracle_id][key][zone] as number;
				}
			}
		}
	};

	readonly mutate = {
		add_cards: (oracle_id: string, scryfall_id: string, zone: DeckZone, n: number): void => {
			this.ledger().addCards({ card: oracle_id, variant: { printing: scryfall_id } }, zone, n);
		},
		remove_cards: (oracle_id: string, zone: Zone, n: number): void => {
			this.ledger().moveAny(oracle_id, zone, 'removed', n);
		},
		move_cards: (oracle_id: string, src: DeckZone, dest: DeckZone, n: number): void => {
			this.ledger().moveAny(oracle_id, src, dest, n);
		}
	};
}
