import { query_client, type CardResponse } from '$lib';
import type { Card } from '@card-confluence/wasm-browser';

export function use_card(
	getId: () => Card['oracle_id'],
	debounce?: number,
	key?: string | undefined
) {
	const id = $derived(getId());
	key ??= crypto.randomUUID();
	let timeout: NodeJS.Timeout;

	$effect(() => {
		query_client.track_invalidations();
		if (debounce) {
			timeout = setTimeout(() => query_client.request_card(id, key), debounce);
		} else {
			query_client.request_card(id, key);
		}
		return () => clearTimeout(timeout);
	});

	return {
		get card(): CardResponse {
			return query_client.card_slot(id);
		}
	};
}
