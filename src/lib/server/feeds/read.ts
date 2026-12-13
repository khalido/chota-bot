/**
 * Reading the feed reader's entries back: the agent's `news` tool now, the
 * prints later. Best first: Jev's "worth showing" (unjudged entries count as
 * middling), then newest. The same story from two feeds is listed once.
 */
import { and, count, desc, eq, gte, inArray, isNull, like, or, sql, type SQL } from 'drizzle-orm';
import type { FeedTopic } from '#lib/config.ts';
import type { FeedsDb } from './db.ts';
import { feed, feedEntry } from './schema.ts';

export interface NewsQuery {
	topic?: FeedTopic;
	/** Words to find in the title, summary, text or feed name, e.g. "karpathy" or "llm agents". */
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
	// The same story from two feeds is one item: the best-scored row leads, and
	// a duplicate adds its discussion link, and its no-rewrite licence rule. Of two
	// digests the HN one wins: it covers the article and what the thread thinks.
	const byKey = new Map<string, NewsItem>();
	for (const r of rows) {
		const key = r.canonicalUrl ?? `${r.feedId}:${r.guid}`;
		const had = byKey.get(key);
		if (had) {
			if (r.digest && (!had.digest || (r.discussionUrl && !had.discussion))) had.digest = r.digest;
			had.discussion ??= r.discussionUrl;
			had.noRewrite ||= r.noRewrite;
			continue;
		}
		if (byKey.size >= (q.limit ?? 10)) continue;
		byKey.set(key, {
			title: r.title,
			source: r.feedTitle ?? new URL(r.feedUrl).hostname,
			topic: r.topic,
			published: r.publishedAt ?? r.seenAt,
			link: r.link,
			summary: r.summary,
			digest: r.digest,
			tags: r.tags ?? [],
			worth: r.pickP,
			discussion: r.discussionUrl,
			image: r.imageUrl,
			noRewrite: r.noRewrite
		});
	}
	// A no-rewrite item is quoted as sent, so it never carries a digest, even a merged copy's.
	return [...byKey.values()].map((i) => (i.noRewrite ? { ...i, digest: null } : i));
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
