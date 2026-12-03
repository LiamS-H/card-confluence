/// <reference lib="webworker" />

import init, {
	CardConfluenceBrowser,
	type MetaData,
	type MetaDataSource
} from '@card-confluence/wasm-browser';

import { QueryEventsChannel, QueryReqChannel, QueryResChannel } from '../channels';
import {
	handle_query_request,
	setWorkerStatus,
	worker_status,
	type DBStatus,
	type QueryWorkerMessage,
	type Mode
} from './queries';
import { get_remote_metadata, get_opfs_metadata, compare_metadata } from '../db-meta';
import { download_db } from '../download-worker/factory';

const PUBLIC_PARQUET_LATEST = import.meta.env.VITE_PUBLIC_PARQUET_LATEST;
const wasm_ready = init();

interface Config {
	use_local: boolean;
	in_memory: boolean;
}

// ───────────────────────── sessions ─────────────────────────

interface Session {
	mode: Mode;
	browser: CardConfluenceBrowser;
	metadata: MetaData;
	/** in-flight queries; awaited before the browser is freed */
	pending: Set<Promise<unknown>>;
}

let session: Session | null = null;

const source_of = (mode: Mode) => (mode === 'http' ? 'remote' : 'local');
const is_opfs = (mode: Mode) => mode !== 'http';
const local_mode = (cfg: Config): Mode => (cfg.in_memory ? 'local_mem' : 'local');

async function retire(old: Session | null) {
	if (!old) return;
	await Promise.allSettled(old.pending);
	old.browser.free(); // drops OPFS handles
}

function open_browser(mode: Mode, metadata: MetaData): Promise<CardConfluenceBrowser> {
	switch (mode) {
		case 'http':
			return CardConfluenceBrowser.new_http(PUBLIC_PARQUET_LATEST, metadata);
		case 'local':
			return CardConfluenceBrowser.new_opfs(metadata);
		case 'local_mem':
			return CardConfluenceBrowser.new_opfs_in_memory(metadata);
		default:
			return null as never;
	}
}

/**
 * Make `mode` the serving session. Returns true on success.
 * http sessions are opened *before* the old session is retired, so there's no serving gap.
 * Local-to-local must retire first because OPFS handles are exclusive.
 */
async function switch_to(mode: Mode, metadata: MetaData): Promise<boolean> {
	if (session?.mode === mode) return true;

	const source = source_of(mode);
	setWorkerStatus({
		state: mode === 'http' ? 'connecting' : 'processing',
		data: source
	} as DBStatus);

	if (session && is_opfs(session.mode) && is_opfs(mode)) {
		const old = session;
		session = null;
		await retire(old);
	}

	let browser: CardConfluenceBrowser;
	try {
		browser = await open_browser(mode, metadata);
	} catch (err) {
		setWorkerStatus({ state: 'error', data: source, message: `Failed to open ${mode}: ${err}` });
		return false;
	}

	const old = session;
	session = { mode, browser, metadata, pending: new Set() };
	setWorkerStatus({ state: 'ready', data: source, metadata });
	await retire(old);
	return true;
}

// ───────────────────────── download offers ─────────────────────────

interface Offer {
	id: string;
	sources: MetaDataSource[];
	reason: 'missing' | 'outdated';
	resolve: (approved: boolean | null) => void;
}
let offer: Offer | null = null;

function announce_offer() {
	if (!offer) return;
	QueryEventsChannel.postMessage({
		type: 'update-available',
		offer_id: offer.id,
		sources: offer.sources,
		reason: offer.reason
	});
}

/** true = approved, false = declined, null = a newer config arrived while waiting. */
async function request_approval(
	sources: MetaDataSource[],
	reason: Offer['reason'],
	interrupted: Promise<void>
): Promise<boolean | null> {
	const { promise, resolve } = Promise.withResolvers<boolean | null>();
	const mine: Offer = { id: crypto.randomUUID(), sources, reason, resolve };
	offer = mine;
	announce_offer();

	const result = await Promise.race([promise, interrupted.then(() => null)]);

	if (offer === mine) {
		offer = null;
		if (result === null) {
			// withdraw, so every tab's prompt disappears
			QueryEventsChannel.postMessage({
				type: 'download-response',
				offer_id: mine.id,
				approve: false
			});
		}
	}
	return result;
}

async function run_download(sources: MetaDataSource[]): Promise<boolean> {
	const result = await download_db({ sources }, (progress) => {
		setWorkerStatus({ state: 'downloading', data: 'remote', ...progress } as DBStatus);
	});

	// we're on http while downloading, so report that as the steady state again
	if (session) {
		setWorkerStatus({ state: 'ready', data: source_of(session.mode), metadata: session.metadata });
	}

	if (result.status === 'error') {
		console.error('[worker] download failed', result);
		QueryEventsChannel.postMessage({ type: 'download-complete', success: false, error: result });
		return false;
	}
	QueryEventsChannel.postMessage({ type: 'download-complete', success: true });
	return true;
}

// ───────────────────────── reconcile ─────────────────────────

async function reconcile(cfg: Config, interrupted: Promise<void>) {
	await wasm_ready;
	let stale = false;
	interrupted.then(() => (stale = true));

	const [remote, remote_err] = await get_remote_metadata(PUBLIC_PARQUET_LATEST);
	if (remote_err !== null) console.warn('[worker] unable to read remote metadata', remote_err);

	// ── http only ──
	if (!cfg.use_local) {
		if (remote_err) {
			setWorkerStatus({
				state: 'error',
				data: 'remote',
				message: `Unable to read remote metadata: ${JSON.stringify(remote_err)}`
			});
			return;
		}
		await switch_to('http', remote);
		return;
	}

	// ── local ──
	const [local, local_err] = await get_opfs_metadata();

	// 1. serve *something* immediately: old local data if valid, otherwise http.
	if (local_err) {
		if (remote_err) {
			setWorkerStatus({
				state: 'error',
				data: 'local',
				message: 'No local database and the remote is unreachable.'
			});
			return;
		}
		console.log('[worker] no usable local db.', local_err);
		if (!(await switch_to('http', remote))) return;
	} else {
		if (!(await switch_to(local_mode(cfg), local))) return;
	}
	if (remote_err || stale) return;

	// 2. is there anything to download?
	let sources: MetaDataSource[] | null = null;
	let reason: Offer['reason'] = 'missing';
	if (local_err) {
		sources = remote.sources;
	} else {
		const diff = compare_metadata(local, remote);
		if (diff.sources.length > 0) {
			sources = diff.sources;
			reason = 'outdated';
		} else {
			console.log('[worker] local db is up to date.');
		}
	}
	if (!sources) return;

	// 3. ask the client's side whether to download
	const approved = await request_approval(sources, reason, interrupted);
	if (approved !== true) return; // declined or superseded

	// 4. download while serving http (this retires any local session first)
	if (!(await switch_to('http', remote))) return;
	if (!(await run_download(sources))) return;
	if (stale) return; // the next reconcile picks up from the fresh files

	// 5. open the fresh local db
	const [meta, err] = await get_opfs_metadata();
	if (err) {
		setWorkerStatus({
			state: 'error',
			data: 'local',
			message: `OPFS error, unable to read metadata.json ${JSON.stringify(err)}`
		});
		return;
	}
	await switch_to(local_mode(cfg), meta);
}

// ───────────────────────── single-flight scheduler ─────────────────────────

let active: Config | null = null;
let latest: Config | null = null;
let interrupt = Promise.withResolvers<void>();
let drain_promise: Promise<void> | null = null;

const same = (a: Config | null, b: Config | null) =>
	!!a && !!b && a.use_local === b.use_local && a.in_memory === b.in_memory;

function configure(cfg: Config) {
	if (same(cfg, latest ?? active)) return; // e.g. an unrelated settings change re-fired the effect
	latest = cfg;
	interrupt.resolve(); // wake an in-progress approval wait
	drain_promise ??= drain();
}

async function drain() {
	try {
		while (latest) {
			const cfg = latest;
			latest = null;
			active = cfg;
			interrupt = Promise.withResolvers<void>();
			try {
				await reconcile(cfg, interrupt.promise);
			} catch (err) {
				console.error('[worker] reconcile failed', err);
				setWorkerStatus({ state: 'error', data: 'local', message: String(err) });
			}
		}
	} finally {
		drain_promise = null;
	}
}

// ───────────────────────── messaging ─────────────────────────

// Queries never wait on lifecycle work: serve from whatever session exists *now*.
// If there is none, drop. The client resends in-flight requests when status becomes 'ready'.
QueryReqChannel.onmessage(async (event) => {
	await wasm_ready;
	const s = session;
	if (!s) {
		console.warn('[worker] dropped query: no active session');
		return;
	}

	const work = handle_query_request(s.browser, event.data);
	s.pending.add(work);
	try {
		QueryResChannel.postMessage(await work);
	} catch (err) {
		console.error('[worker] query failed:', err);
	} finally {
		s.pending.delete(work);
	}
});

QueryEventsChannel.onmessage((event) => {
	const e = event.data;
	switch (e.type) {
		case 'db-check':
			QueryEventsChannel.postMessage({ type: 'db-status', status: worker_status });
			announce_offer(); // late-joining tabs still see the prompt
			return;
		case 'download-response':
			if (offer?.id === e.offer_id) offer.resolve(e.approve);
			return;
	}
});

onmessage = async (event) => {
	const msg: QueryWorkerMessage = event.data;
	switch (msg.action) {
		case 'configure':
			configure({ use_local: msg.use_local, in_memory: msg.in_memory });
			return;
		case 'destroy': {
			latest = null;
			interrupt.resolve();
			await drain_promise;
			const old = session;
			session = null;
			await retire(old);
			postMessage(undefined); // lets the client know destruction succeeded
			return;
		}
	}
};
