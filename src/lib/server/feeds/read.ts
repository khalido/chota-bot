/**
 * Reading the feed reader's entries back: the agent's `news` tool now, the
 * prints later. Best first: Jev's "worth showing" (unjudged entries count as
 * middling), then newest. The same story from two feeds is listed once.
 */
import { and, count, desc, eq, gte, inArray, isNull, like, or, sql, type SQL } from 'drizzle-orm';
import type { FeedTopic } from '#lib/config.ts';
import type { FeedsDb } from './db.ts';
import { canonicalUrl, hnDiscussion } from './parse.ts';
import { feed, feedEntry } from './schema.ts';

export interface NewsQuery {
	topic?: FeedTopic;
	/** Words to find in the title, summary, digest, text or feed name, e.g. "karpathy" or "llm agents". */
	query?: string;
	/** How far back; default a week. */
	days?: number;
	/** Only entries carrying this Jev tag, e.g. "maths" or "kid-friendly". */
	tag?: string;
	limit?: number;
}

export interface NewsItem {
	title: string;
	source: string;
	topic: string;
	published: Date;
	link: string | null;
	summary: string;
	/** A short write-up from `feed-digest`, when one was made. */
	digest: string | null;
	tags: string[];
	worth: number | null;
	discussion: string | null;
	image: string | null;
	noRewrite: boolean;
}

const DAY = 86_400_000;

export function findNews(db: FeedsDb, q: NewsQuery, now = new Date()): NewsItem[] {
	const since = new Date(now.getTime() - (q.days ?? 7) * DAY);
	const when = sql`coalesce(${feedEntry.publishedAt}, ${feedEntry.seenAt})`;
	const where: SQL[] = [isNull(feedEntry.expiredAt), gte(when, since.getTime())];
	if (q.topic) where.push(eq(feed.topic, q.topic));
	for (const word of (q.query ?? '').split(/\s+/).filter(Boolean)) {
		const p = `%${word}%`;
		where.push(
			or(
				like(feedEntry.title, p),
				like(feedEntry.summary, p),
				like(feedEntry.digest, p),
				like(feedEntry.body, p),
				like(feed.title, p),
				like(feed.url, p)
			)!
		);
	}
	if (q.tag)
		where.push(sql`exists (select 1 from json_each(${feedEntry.tags}) where value = ${q.tag})`);
	// Only the columns a listing shows: a year of bodies stays on disk.
	const rows = db
		.select({
			feedId: feed.id,
			feedTitle: feed.title,
			feedUrl: feed.url,
			topic: feed.topic,
			noRewrite: feed.noRewrite,
			guid: feedEntry.guid,
			canonicalUrl: feedEntry.canonicalUrl,
			title: feedEntry.title,
			publishedAt: feedEntry.publishedAt,
			seenAt: feedEntry.seenAt,
			link: feedEntry.link,
			summary: feedEntry.summary,
			digest: feedEntry.digest,
			tags: feedEntry.tags,
			pickP: feedEntry.pickP,
			discussionUrl: feedEntry.discussionUrl,
			imageUrl: feedEntry.imageUrl
		})
		.from(feedEntry)
		.innerJoin(feed, eq(feed.id, feedEntry.feedId))
		.where(and(...where))
		.orderBy(desc(sql`coalesce(${feedEntry.pickP}, 0.5)`), desc(when))
		.limit((q.limit ?? 10) * 3)
		.all();
	// The same story from two feeds is one item, led by the best-scored row.
	const leads = new Map<string, (typeof rows)[number]>();
	for (const r of rows) {
		const key = r.canonicalUrl ?? `${r.feedId}:${r.guid}`;
		if (!leads.has(key) && leads.size < (q.limit ?? 10)) leads.set(key, r);
	}
	// Its copies are looked up afresh: the query may have matched only one of them, and
	// another can hold the HN thread or the no-rewrite rule.
	const urls = [...leads.values()].flatMap((r) => r.canonicalUrl ?? []);
	const copies = db
		.select({
			canonicalUrl: feedEntry.canonicalUrl,
			discussionUrl: feedEntry.discussionUrl,
			digest: feedEntry.digest,
			noRewrite: feed.noRewrite
		})
		.from(feedEntry)
		.innerJoin(feed, eq(feed.id, feedEntry.feedId))
		.where(and(isNull(feedEntry.expiredAt), inArray(feedEntry.canonicalUrl, urls)))
		.all();
	return [...leads.values()].map((r) => ({
		title: r.title,
		source: r.feedTitle ?? new URL(r.feedUrl).hostname,
		topic: r.topic,
		published: r.publishedAt ?? r.seenAt,
		link: r.link,
		summary: r.summary,
		tags: r.tags ?? [],
		worth: r.pickP,
		image: r.imageUrl,
		...shared(r.canonicalUrl ? copies.filter((c) => c.canonicalUrl === r.canonicalUrl) : [r])
	}));
}

/**
 * What a story takes from all its copies: the HN thread, the digest and the
 * licence. Of two digests the HN one wins, since it covers the article and what
 * the thread thinks. A no-rewrite story is quoted as sent, so it has none.
 */
function shared(
	copies: { discussionUrl: string | null; digest: string | null; noRewrite: boolean }[]
) {
	const onHn = copies.find((c) => c.discussionUrl);
	const noRewrite = copies.some((c) => c.noRewrite);
	const digest = onHn?.digest ?? copies.find((c) => c.digest)?.digest ?? null;
	return {
		discussion: onHn?.discussionUrl ?? null,
		digest: noRewrite ? null : digest,
		noRewrite
	};
}

export interface StoredEntry {
	title: string;
	source: string;
	published: Date;
	link: string | null;
	discussion: string | null;
	digest: string | null;
	/** The longest text kept from any feed's copy; the summary when none has a body. */
	text: string;
	/** The stored text stops before the post does. */
	truncated: boolean;
	noRewrite: boolean;
}

/**
 * One entry with its stored text, by its link, its HN thread or words of its
 * title (newest match). Not by id: chat history keeps the agent's words, not
 * its tool results, so a link or title is all a later "tell me more" has.
 */
export function openEntry(db: FeedsDb, ref: string): StoredEntry | null {
	const url = canonicalUrl(ref.trim());
	const thread = url && hnDiscussion(ref);
	// Punctuation dropped, so a quoted title still matches.
	const words = ref.split(/[^\p{L}\p{N}]+/u).filter(Boolean);
	if (words.length === 0) return null;
	const match = url
		? or(eq(feedEntry.canonicalUrl, url), thread ? eq(feedEntry.discussionUrl, thread) : undefined)
		: and(...words.map((w) => like(feedEntry.title, `%${w}%`)));
	const when = sql`coalesce(${feedEntry.publishedAt}, ${feedEntry.seenAt})`;
	const find = (where: SQL | undefined, limit: number) =>
		db
			.select({ entry: feedEntry, feed })
			.from(feedEntry)
			.innerJoin(feed, eq(feed.id, feedEntry.feedId))
			.where(and(isNull(feedEntry.expiredAt), where))
			.orderBy(desc(when))
			.limit(limit)
			.all();
	const [found] = find(match, 1);
	if (!found) return null;
	const key = found.entry.canonicalUrl;
	const copies = key ? find(eq(feedEntry.canonicalUrl, key), 10) : [found];
	const longest = copies.reduce((a, b) =>
		(b.entry.body?.length ?? 0) > (a.entry.body?.length ?? 0) ? b : a
	).entry;
	return {
		title: found.entry.title,
		source: found.feed.title ?? new URL(found.feed.url).hostname,
		published: found.entry.publishedAt ?? found.entry.seenAt,
		link: found.entry.link,
		text: longest.body || longest.summary,
		truncated: longest.body ? longest.bodyTruncated : true,
		...shared(copies.map((c) => ({ ...c.entry, noRewrite: c.feed.noRewrite })))
	};
}

/** Feeds and how they're doing, for the agent and /admin: entries kept, last good fetch, last error. */
export function feedStatus(db: FeedsDb, urls?: string[]) {
	return db
		.select({
			url: feed.url,
			title: feed.title,
			topic: feed.topic,
			entries: count(feedEntry.id),
			lastOkAt: feed.lastOkAt,
			lastError: feed.lastError,
			failures: feed.consecutiveFailures
		})
		.from(feed)
		.leftJoin(feedEntry, eq(feedEntry.feedId, feed.id))
		.where(urls ? inArray(feed.url, urls) : undefined)
		.groupBy(feed.id)
		.all();
}
