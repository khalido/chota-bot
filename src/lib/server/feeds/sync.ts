/**
 * Fetching the feeds in `chota.config.ts > feeds` into `data/feeds.db`
 * (docs/feeds.md § Fetch). Each feed is asked only for what changed (its
 * stored ETag and Last-Modified), four at a time; one that fails records why
 * on its row and backs off, and the rest go on. Entries keep their text for
 * `KEEP_DAYS`, then lose it and keep their row (`expireOld`).
 */
import { and, eq, inArray, isNull, lt, or } from 'drizzle-orm';
import type { Feed } from '#lib/config.ts';
import type { FeedsDb } from './db.ts';
import { feedRows } from './parse.ts';
import { feed, feedEntry, type FeedRow } from './schema.ts';

/** How long an entry keeps its text (KO, 9 Dec: keep a year; a shorter keep for busy feeds can come later). */
export const KEEP_DAYS = 365;
/** A feed with no good fetch for this long is listed in the stale alert. */
export const STALE_HOURS = 48;
const NEVER_OK_FAILURES = 5;
const FEED_TIMEOUT_MS = 30_000;
const MAX_BYTES = 5 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const PARALLEL = 4;
const USER_AGENT = 'chota/1.0 (family home bot; +https://github.com/khalido/chota-bot)';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

export interface SyncDeps {
	fetch?: typeof fetch;
	now?: () => Date;
}

export interface FeedResult {
	url: string;
	status: 'new' | 'unchanged' | 'failed' | 'waiting';
	inserted: number;
	error?: string;
}

export interface SyncRun {
	feeds: number;
	inserted: number;
	unchanged: number;
	failed: number;
	waiting: number;
	results: FeedResult[];
}

/** Put the config's feeds in the table (topic and audience follow the config). Feeds left out keep their entries. */
export function upsertFeeds(db: FeedsDb, feeds: Feed[]): FeedRow[] {
	for (const f of feeds) {
		const set = { topic: f.topic, audience: f.for ?? 'family', noRewrite: f.noRewrite ?? false };
		db.insert(feed)
			.values({ url: f.url, ...set })
			.onConflictDoUpdate({ target: feed.url, set })
			.run();
	}
	return feeds.map((f) => db.select().from(feed).where(eq(feed.url, f.url)).get()!);
}

/** Read a response body, refusing one past `MAX_BYTES`. */
async function readCapped(res: Response): Promise<string> {
	const declared = Number(res.headers.get('content-length'));
	if (declared > MAX_BYTES) {
		await res.body?.cancel();
		throw new Error(`too big: ${declared} bytes`);
	}
	if (!res.body) return '';
	const reader = res.body.getReader();
	const chunks: Uint8Array[] = [];
	let total = 0;
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		total += value.byteLength;
		if (total > MAX_BYTES) {
			await reader.cancel();
			throw new Error(`too big: over ${MAX_BYTES} bytes`);
		}
		chunks.push(value);
	}
	return new TextDecoder().decode(Buffer.concat(chunks));
}

/**
 * GET with redirects followed by hand (at most five), so the final URL is
 * known. One timeout covers every hop and the body read.
 */
async function get(
	url: string,
	headers: Record<string, string>,
	fetchFn: typeof fetch,
	signal: AbortSignal
) {
	let current = url;
	for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
		const res = await fetchFn(current, {
			headers: {
				'user-agent': USER_AGENT,
				accept:
					'application/rss+xml, application/atom+xml, application/feed+json, application/xml, text/xml, */*',
				...headers
			},
			redirect: 'manual',
			signal
		});
		const location = res.headers.get('location');
		if (res.status >= 300 && res.status < 400 && res.status !== 304 && location) {
			await res.body?.cancel();
			current = new URL(location, current).href;
			continue;
		}
		return { res, finalUrl: current };
	}
	throw new Error(`more than ${MAX_REDIRECTS} redirects`);
}

/** When to try a failing feed again: next run for the first two failures, then 2, 4, 8… hours, at most a day. */
export function backoffUntil(failures: number, now: Date, retryAfter?: string | null): Date {
	const fromHeader = retryAfter
		? /^\d+$/.test(retryAfter)
			? now.getTime() + Number(retryAfter) * 1000
			: Date.parse(retryAfter)
		: NaN;
	if (!Number.isNaN(fromHeader) && fromHeader > now.getTime())
		return new Date(Math.min(fromHeader, now.getTime() + DAY));
	const hours = failures <= 2 ? 0 : Math.min(2 ** (failures - 2), 24);
	return new Date(now.getTime() + hours * HOUR);
}

async function syncOne(
	db: FeedsDb,
	row: FeedRow,
	fetchFn: typeof fetch,
	now: Date
): Promise<FeedResult> {
	if (row.gone || (row.nextFetchAt && row.nextFetchAt > now)) {
		return { url: row.url, status: 'waiting', inserted: 0 };
	}
	const headers: Record<string, string> = {};
	if (row.etag) headers['if-none-match'] = row.etag;
	if (row.lastModified) headers['if-modified-since'] = row.lastModified;
	let res: Response | undefined;
	try {
		const got = await get(row.url, headers, fetchFn, AbortSignal.timeout(FEED_TIMEOUT_MS));
		res = got.res;
		const finalUrl = got.finalUrl === row.url ? null : got.finalUrl;
		if (res.status === 304) {
			await res.body?.cancel();
			db.update(feed)
				.set({
					fetchedAt: now,
					lastOkAt: now,
					lastError: null,
					consecutiveFailures: 0,
					nextFetchAt: null
				})
				.where(eq(feed.id, row.id))
				.run();
			return { url: row.url, status: 'unchanged', inserted: 0 };
		}
		if (!res.ok) {
			await res.body?.cancel();
			throw new Error(`${res.status} ${res.statusText}`.trim());
		}
		const text = await readCapped(res);
		const cutoff = new Date(now.getTime() - KEEP_DAYS * DAY);
		const parsed = feedRows(text, { id: row.id, url: got.finalUrl }, now, cutoff);
		let inserted = 0;
		db.transaction((tx) => {
			for (const values of parsed.rows) {
				const r = tx.insert(feedEntry).values(values).onConflictDoNothing().run();
				inserted += r.changes;
			}
			tx.update(feed)
				.set({
					title: parsed.title?.trim() || row.title,
					finalUrl,
					etag: res!.headers.get('etag'),
					lastModified: res!.headers.get('last-modified'),
					fetchedAt: now,
					lastOkAt: now,
					lastError: null,
					consecutiveFailures: 0,
					nextFetchAt: null
				})
				.where(eq(feed.id, row.id))
				.run();
		});
		return { url: row.url, status: 'new', inserted };
	} catch (err) {
		const error = (err instanceof Error ? err.message : String(err)).slice(0, 300);
		const failures = row.consecutiveFailures + 1;
		db.update(feed)
			.set({
				fetchedAt: now,
				lastError: error,
				consecutiveFailures: failures,
				nextFetchAt: backoffUntil(failures, now, res?.headers.get('retry-after')),
				gone: res?.status === 410
			})
			.where(eq(feed.id, row.id))
			.run();
		return { url: row.url, status: 'failed', inserted: 0, error };
	}
}

/** Fetch every feed in the config, `PARALLEL` at a time. Never throws for one feed. */
export async function syncFeeds(db: FeedsDb, feeds: Feed[], deps: SyncDeps = {}): Promise<SyncRun> {
	const fetchFn = deps.fetch ?? fetch;
	const now = (deps.now ?? (() => new Date()))();
	const rows = upsertFeeds(db, feeds);
	const results: FeedResult[] = [];
	let next = 0;
	const worker = async () => {
		while (next < rows.length) {
			const row = rows[next++];
			results.push(await syncOne(db, row, fetchFn, now));
		}
	};
	await Promise.all(Array.from({ length: Math.min(PARALLEL, rows.length) }, worker));
	const count = (s: FeedResult['status']) => results.filter((r) => r.status === s).length;
	return {
		feeds: rows.length,
		inserted: results.reduce((n, r) => n + r.inserted, 0),
		unchanged: count('unchanged'),
		failed: count('failed'),
		waiting: count('waiting'),
		results
	};
}

/** Entries past `KEEP_DAYS` lose their text and keep their row. Returns how many. */
export function expireOld(db: FeedsDb, now = new Date()): number {
	const before = new Date(now.getTime() - KEEP_DAYS * DAY);
	return db
		.update(feedEntry)
		.set({ summary: '', body: null, expiredAt: now })
		.where(
			and(
				isNull(feedEntry.expiredAt),
				or(
					lt(feedEntry.publishedAt, before),
					and(isNull(feedEntry.publishedAt), lt(feedEntry.seenAt, before))
				)
			)
		)
		.run().changes;
}

/**
 * Feeds in the config that answered 410 Gone (parked: take them out of the
 * config), or are failing and have had no good fetch for
 * `STALE_HOURS` — or never had one, after `NEVER_OK_FAILURES` tries (a feed
 * added with a wrong URL).
 */
export function staleFeeds(db: FeedsDb, urls: string[], now = new Date()): FeedRow[] {
	const before = now.getTime() - STALE_HOURS * HOUR;
	return db
		.select()
		.from(feed)
		.where(inArray(feed.url, urls))
		.all()
		.filter(
			(f) =>
				f.gone ||
				(f.consecutiveFailures > 0 &&
					(f.lastOkAt ? f.lastOkAt.getTime() < before : f.consecutiveFailures >= NEVER_OK_FAILURES))
		);
}
