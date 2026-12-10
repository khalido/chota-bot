/**
 * `data/feeds.db`'s tables (docs/feeds.md): the feeds in `chota.config.ts >
 * feeds` and their entries, a year of them. Its own file, so a year of text
 * stays out of `home.db` and its nightly backup. Migrations live in
 * `drizzle-feeds/` and run when the file is opened (`db.ts`); generate one
 * with `bunx drizzle-kit generate --config drizzle-feeds.config.ts --name <what>`.
 */
import { index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

const ms = (name: string) => integer(name, { mode: 'timestamp_ms' });

/**
 * A feed and what a conditional GET and the backoff need. Topic, audience and
 * `no_rewrite` are copied from the config on every run, so editing the config
 * moves the feed.
 */
export const feed = sqliteTable('feed', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	url: text('url').notNull().unique(),
	title: text('title'),
	topic: text('topic').notNull(),
	audience: text('audience', { enum: ['ko', 'kids', 'family'] })
		.notNull()
		.default('family'),
	noRewrite: integer('no_rewrite', { mode: 'boolean' }).notNull().default(false),
	/** Where the last fetch ended up after redirects, when that wasn't `url`. */
	finalUrl: text('final_url'),
	etag: text('etag'),
	lastModified: text('last_modified'),
	fetchedAt: ms('fetched_at'),
	lastOkAt: ms('last_ok_at'),
	lastError: text('last_error'),
	consecutiveFailures: integer('consecutive_failures').notNull().default(0),
	/** Not fetched before this: the backoff after failures, or a server's Retry-After. */
	nextFetchAt: ms('next_fetch_at'),
	/** A 410 Gone: never fetched again, and listed in the stale-feeds alert until it's taken out of the config. */
	gone: integer('gone', { mode: 'boolean' }).notNull().default(false)
});

/**
 * One entry. `summary` is short plain text; `body` the feed's own full text
 * when it sends one. Past `KEEP_DAYS` both are cleared and `expired_at` set;
 * the row stays, so a feed that still lists it doesn't bring it back as new.
 */
export const feedEntry = sqliteTable(
	'feed_entry',
	{
		id: integer('id').primaryKey({ autoIncrement: true }),
		feedId: integer('feed_id')
			.notNull()
			.references(() => feed.id, { onDelete: 'cascade' }),
		/** The entry's guid, else id, else link. */
		guid: text('guid').notNull(),
		link: text('link'),
		/** The link without tracking parameters: the same story from two feeds counts once. */
		canonicalUrl: text('canonical_url'),
		title: text('title').notNull(),
		author: text('author'),
		/** Null when the feed's date wouldn't parse; a date in the future is stored as seen_at. */
		publishedAt: ms('published_at'),
		seenAt: ms('seen_at').notNull(),
		summary: text('summary').notNull().default(''),
		bodyTruncated: integer('body_truncated', { mode: 'boolean' }).notNull().default(false),
		imageUrl: text('image_url'),
		/** The Hacker News thread, for hnrss entries. */
		discussionUrl: text('discussion_url'),
		/** Jev's tags at or above the threshold (feed-judge). */
		tags: text('tags', { mode: 'json' }).$type<string[]>(),
		/** P("worth showing"), the model that said it and the questions' hash. */
		pickP: real('pick_p'),
		pickModel: text('pick_model'),
		pickHash: text('pick_hash'),
		judgedAt: ms('judged_at'),
		judgeAttempts: integer('judge_attempts').notNull().default(0),
		expiredAt: ms('expired_at'),
		/** A short write-up from a `feed-digest` recipe (hn, kids, brief). */
		digest: text('digest'),
		/** "<recipe> · <model>" once written, or "<recipe> · skip: <why>" when there was nothing to summarise. */
		digestBy: text('digest_by'),
		digestTries: integer('digest_tries').notNull().default(0),
		// The big columns last: SQLite reads past a large value to reach any column after it,
		// so the filters above (expired_at, judged_at, dates) never touch a year of text.
		/** Every tag probability, so a threshold can move without asking again. */
		judgement: text('judgement', { mode: 'json' }).$type<Record<string, number>>(),
		/** The feed's own full text, up to 256 KB. */
		body: text('body')
	},
	(t) => [
		uniqueIndex('feed_entry_feed_guid').on(t.feedId, t.guid),
		index('feed_entry_judge_queue').on(t.judgedAt, t.seenAt),
		index('feed_entry_by_feed_date').on(t.feedId, t.publishedAt),
		index('feed_entry_canonical').on(t.canonicalUrl)
	]
);

export type FeedRow = typeof feed.$inferSelect;
export type FeedEntryRow = typeof feedEntry.$inferSelect;
export type NewFeedEntry = typeof feedEntry.$inferInsert;
