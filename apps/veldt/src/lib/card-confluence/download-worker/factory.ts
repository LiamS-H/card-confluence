import DownLoadWorker from '$lib/card-confluence/download-worker?worker';
import type { DownloadRequest, DownloadMessage, DownloadResponse } from '.';

export interface DBProgress {
	downloaded: number;
	total: number;
}

export function download_db(
	request: DownloadRequest,
	progress: (prog: DBProgress) => void
): Promise<DownloadResponse> {
	const { promise, resolve } = Promise.withResolvers<DownloadResponse>();
	const worker = new DownLoadWorker();

	// Terminating on settle is the handle-release guarantee: the thread dies, its handles die.
	const finish = (response: DownloadResponse) => {
		worker.terminate();
		resolve(response);
	};

	worker.onmessage = (event: MessageEvent<DownloadMessage>) => {
		const data = event.data;
		if (data.status === 'progress') {
			progress({ downloaded: data.downloaded, total: data.total });
			return;
		}
		finish(data);
	};

	worker.onerror = (e) => {
		console.error('[worker] download sub-worker error:', e);
		finish({
			status: 'error',
			type: 'worker-error',
			message: e.message || 'download worker crashed'
		});
	};

	worker.postMessage(request);
	return promise;
}
