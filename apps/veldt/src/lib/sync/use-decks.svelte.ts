import type { DeckStruct } from '@veldt/yjs-schema';
import { sync_client } from './client';
import * as Y from 'yjs';

export function use_decks() {
	const root = sync_client.decks_root;
	let decks = $state(Array.from(root.keys()));

	$effect(() => {
		function observer(e: Y.YMapEvent<DeckStruct>) {
			if (e.keysChanged.size > 0) {
				decks = Array.from(root.keys());
			}
		}
		root.observe(observer);
		return () => root.unobserve(observer);
	});
	return {
		get ids() {
			return decks;
		}
	};
}
