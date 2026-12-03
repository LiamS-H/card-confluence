import type { JSONError, OPFSError, FetchError } from '../errors';
import { typedJSONParse, type SchemaFor } from '../json';

let rootPromise: Promise<FileSystemDirectoryHandle> | null = null;
export function getOpfsRoot(): Promise<FileSystemDirectoryHandle> {
	if (!rootPromise) {
		rootPromise = navigator.storage.getDirectory();
	}
	return rootPromise;
}

function discernOPFSError(e: DOMException, path: string): OPFSError {
	if (e.name === 'NotFoundError') {
		return {
			type: 'opfs_not_found',
			path,
			message: `File not found: ${path}`,
			cause: e
		};
	}
	if (e.name === 'NoModificationAllowedError') {
		return {
			type: 'opfs_error',
			message:
				'The card database is in use by another tab or window. Close other tabs of this site and try again.',
			cause: e
		};
	}
	return { type: 'opfs_error', message: `OPFS Error: ${e.name} - ${e.message}`, cause: e };
}

export async function read_file_from_opfs(path: string): Promise<[File, null] | [null, OPFSError]> {
	try {
		const root = await getOpfsRoot();
		const fileHandle = await root.getFileHandle(path, { create: false });

		const file = await fileHandle.getFile();
		return [file, null];
	} catch (e) {
		if (e instanceof DOMException) {
			return [null, discernOPFSError(e, path)];
		}
		return [null, { type: 'opfs_error', message: `OPFS Error: ${JSON.stringify(e)}`, cause: e }];
	}
}

export async function read_json_from_opfs<T>(
	path: string,
	schema: SchemaFor<T>
): Promise<[T, null] | [null, OPFSError | JSONError]> {
	const [file, err] = await read_file_from_opfs(path);
	if (err) return [null, err];

	const text = await file.text();

	return typedJSONParse(text, schema);
}

export async function download_to_opfs(
	file_url: string,
	opfs_file: string
): Promise<OPFSError | FetchError | null> {
	let response: Response;
	try {
		response = await fetch(file_url);
	} catch (e) {
		return { type: 'no_internet_error', message: '', cause: e };
	}

	if (!response.ok || !response.body) {
		return {
			type: 'fetch_error',
			status_code: response.status,
			message: `Failed to fetch url:${file_url} ${response.status}`,
			cause: response
		};
	}

	try {
		const root = await getOpfsRoot();
		const fileHandle = await root.getFileHandle(opfs_file, { create: true });
		const writable = await fileHandle.createWritable();
		await response.body.pipeTo(writable);
		return null;
	} catch (e) {
		if (e instanceof TypeError) {
			return { type: 'no_internet_error', message: `Network Error: ${e.message}`, cause: e };
		}

		if (e instanceof DOMException) {
			return discernOPFSError(e, opfs_file);
		}
		return { type: 'opfs_error', message: `Unknown Error: ${JSON.stringify(e)}`, cause: e };
	}
}
