/// <reference lib="webworker" />

const PUBLIC_PARQUET_LATEST = import.meta.env.VITE_PUBLIC_PARQUET_LATEST;

import { browser } from '@repo/ts-utils';
import type { OPFSError, JSONError, FetchError } from '@repo/ts-utils/errors';
import { getOpfsRoot } from '@repo/ts-utils/browser/opfs';
import type { MetaDataSource } from '@card-confluence/wasm-browser';

export interface DownloadRequest {
	sources: MetaDataSource[];
}

export type DownloadResponse =
	| {
			status: 'success';
	  }
	| ({
			status: 'error';
	  } & (OPFSError | JSONError | FetchError | { type: 'worker-error'; message: string }));

export type DownloadMessage =
	| {
			status: 'progress';
			downloaded: number;
			total: number;
	  }
	| DownloadResponse;

async function download_sources(request: DownloadRequest): Promise<void> {
	const all_paths = [...request.sources.map((source) => source.path), 'metadata.json'];
	const total = all_paths.length;
	let downloaded = 0;

	const root = await getOpfsRoot();
	await root.removeEntry('metadata.json').catch(() => {});

	console.log('[download] downloading', all_paths);
	for (const path of all_paths) {
		const url = `${PUBLIC_PARQUET_LATEST}/${path}`;

		console.log('[download] downloading', path);
		const error = await browser.opfs.download_to_opfs(url, path);

		if (error) {
			console.error('[download] download error', error);
			postMessage({ status: 'error', ...error } satisfies DownloadMessage);
			return;
		}
		console.log('[download] downloaded', path);

		downloaded++;
		postMessage({ status: 'progress', downloaded, total } satisfies DownloadMessage);
	}

	postMessage({ status: 'success' } satisfies DownloadMessage);
	console.log('[download] finished');
}

console.log('[download] init');

onmessage = async (event) => {
	console.log('[download] starting download');
	await download_sources(event.data);
};
