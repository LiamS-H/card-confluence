import { query_client, type QueryRequest, type QueryResponse } from '$lib';

export function use_query(getQuery: () => QueryRequest, debounce: number) {
	let timeout: ReturnType<typeof setTimeout> | undefined;
	// let first = true;

	function commit(query: QueryRequest) {
		clearTimeout(timeout);
		query_client.request_query(query);
	}

	$effect(() => {
		query_client.track_invalidations();
		const query = getQuery();

		// if (first) {
		// 	first = false;
		// 	commit(query);
		// 	return;
		// }
		timeout = setTimeout(() => commit(query), debounce);
		return () => clearTimeout(timeout);
	});

	// We do this for the slot to change with the query, it fixed wierd issues that can lead to desync
	const response = $derived(query_client.query_slot(getQuery()));

	return {
		get response(): QueryResponse {
			return response;
		},
		query_now: commit
	};
}
