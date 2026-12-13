/**
 * Digests: a short write-up of a feed entry, made by the first recipe that
 * takes it (docs/feeds.md § Digest). The recipes and their prompts live in
 * `jobs/feed-digest.ts`; this file picks the entries, gathers what each recipe
 * reads, and stores the result in three columns on `feed_entry`.
 */
import { generateText } from 'ai';
import { and, desc, eq, gte, isNotNull, isNull, lt, sql } from 'drizzle-orm';
import { logErr } from '#lib/server/log.ts';
import type { FeedsDb } from './db.ts';
import { BODY_CHARS } from './parse.ts';
import { feed, feedEntry } from './schema.ts';
import { fetchArticle, hnThread, PAGE_CHARS } from './web.ts';

/** Digests made per run, newest first. */
export const DIGEST_BATCH = 20;
/** Only entries this recent: a digest is for news, not the year-long archive. */
export const DIGEST_DAYS = 3;
export const MAX_TRIES = 3;
const OUTAGE_AFTER = 3;
const BUDGET_MS = 6 * 60_000;
/** Below this, a fetched page is a stub or a wall: nothing to summarise. */
export const MIN_ARTICLE_CHARS = 400;
/** A feed body this long is the whole post: no fetch needed. */
const FULL_BODY_CHARS = 1_500;
const ARTICLE_CHARS = 20_000;
const THREAD_CHARS = 16_000;

/** An entry as a recipe sees it: no body, so picking never reads a year of text. */
export interface Candidate {
	id: number;
	title: string;
	link: string | null;
	summary: string;
	discussionUrl: string | null;
	tags: string[];
	pickP: number | null;
	feedTitle: string | null;
	feedUrl: string;
	topic: string;
	audience: string;
	noRewrite: boolean;
	digestTries: number;
}

export interface Fetchers {
	hnThread: typeof hnThread;
	fetchArticle: typeof fetchArticle;
}

/** What the model reads; `article` also replaces a shorter stored body. */
export type Gathered = { text: string; article?: string } | { skip: string };

export interface Recipe {
	name: string;
	take: (c: Candidate) => boolean;
	gather: (c: Candidate, body: string | null, f: Fetchers) => Promise<Gathered>;
	/** The system prompt: who it's for and how long. */
	prompt: string;
	/** A gateway model id, e.g. 'anthropic/claude-haiku-5.5'. */
	model: string;
}

const cut = (text: string, max: number) => (text.length <= max ? text : `${text.slice(0, max)}…`);
const source = (c: Candidate) => c.feedTitle ?? new URL(c.feedUrl).hostname;

/** The article and the HN thread; skipped below `minComments`. */
export function gatherThread(minComments: number): Recipe['gather'] {
	return async (c, _body, f) => {
		const id = c.discussionUrl?.match(/id=(\d+)/)?.[1];
		if (!id) return { skip: 'no HN id' };
		const t = await f.hnThread(id);
		if (t.comments < minComments) return { skip: `${t.comments} comments` };
		const article = t.url ? await f.fetchArticle(t.url) : t.text;
		const parts = [`Title: ${t.title}`];
		if (!t.url) {
			if (article) parts.push(`Post:\n${cut(article, ARTICLE_CHARS)}`);
		} else
			parts.push(
				article.length >= MIN_ARTICLE_CHARS
					? `Article (${t.url}):\n${cut(article, ARTICLE_CHARS)}`
					: `The article (${t.url}) couldn't be read; go by the title and the comments.`
			);
		parts.push(
			`Hacker News comments (${t.comments} comments, ${t.points} points), top first:\n${cut(t.thread, THREAD_CHARS)}`
		);
		// A stub isn't the article, so it isn't kept as the entry's body either.
		const read = t.url && article.length >= MIN_ARTICLE_CHARS;
		return { text: parts.join('\n\n'), article: read ? article : undefined };
	};
}

/** The feed's own text when it's the whole post, else the fetched page. */
export const gatherArticle: Recipe['gather'] = async (c, body, f) => {
	let text = body ?? '';
	let article: string | undefined;
	if (text.length < FULL_BODY_CHARS && c.link) {
		article = await f.fetchArticle(c.link);
		if (article.length > text.length) text = article;
	}
	if (text.length < MIN_ARTICLE_CHARS) return { skip: 'too little text' };
	return {
		text: `Title: ${c.title}\nSource: ${source(c)}\n\n${cut(text, ARTICLE_CHARS)}`,
		article
	};
};

export type Write = (
	prompt: string,
	text: string,
	model: string
) => Promise<{ text: string; model: string }>;

const write: Write = async (prompt, text, model) => {
	const r = await generateText({
		model,
		system: prompt,
		prompt: text,
		maxOutputTokens: 600,
		// Haiku thinks by default, and the thinking eats the output budget: a cut-off or empty digest.
		providerOptions: { anthropic: { thinking: { type: 'disabled' } } },
		maxRetries: 1,
		abortSignal: AbortSignal.timeout(60_000)
	});
	const out = r.text.trim();
	if (!out) throw new Error('empty digest');
	if (r.finishReason === 'length') throw new Error('digest cut off');
	return { text: out, model: r.response.modelId };
};

export interface DigestRun {
	made: number;
	skipped: number;
	failed: number;
	gaveUp: number;
	/** Recipes that failed three times with nothing made: the job alerts on these. */
	down: string[];
}

/** Recent judged entries with no digest yet, newest first, each with the first recipe that takes it. */
export function digestQueue(
	db: FeedsDb,
	recipes: Recipe[],
	now = new Date(),
	days = DIGEST_DAYS
): { c: Candidate; recipe: Recipe }[] {
	const when = sql<number>`coalesce(${feedEntry.publishedAt}, ${feedEntry.seenAt})`;
	const rows = db
		.select({
			id: feedEntry.id,
			title: feedEntry.title,
			link: feedEntry.link,
			summary: feedEntry.summary,
			discussionUrl: feedEntry.discussionUrl,
			canonicalUrl: feedEntry.canonicalUrl,
			tags: feedEntry.tags,
			pickP: feedEntry.pickP,
			feedTitle: feed.title,
			feedUrl: feed.url,
			topic: feed.topic,
			audience: feed.audience,
			noRewrite: feed.noRewrite,
			digestTries: feedEntry.digestTries
		})
		.from(feedEntry)
		.innerJoin(feed, eq(feed.id, feedEntry.feedId))
		.where(
			and(
				isNotNull(feedEntry.judgedAt),
				isNull(feedEntry.expiredAt),
				isNull(feedEntry.digestBy),
				lt(feedEntry.digestTries, MAX_TRIES),
				gte(when, now.getTime() - days * 86_400_000)
			)
		)
		.orderBy(desc(when), desc(feedEntry.id))
		.all();
	// The same story from two feeds gets one digest per recipe: skip a link that recipe has
	// already written up or queued. Another recipe's digest doesn't count, so a blog post
	// that later makes HN best still gets the thread's view.
	const key = (recipe: string, url: string) => `${recipe} ${url}`;
	const seen = new Set(
		db
			.select({ url: feedEntry.canonicalUrl, by: feedEntry.digestBy })
			.from(feedEntry)
			.where(and(isNotNull(feedEntry.digest), isNotNull(feedEntry.canonicalUrl)))
			.all()
			.map((r) => key(r.by!.split(' · ')[0], r.url!))
	);
	const queue: { c: Candidate; recipe: Recipe }[] = [];
	for (const { canonicalUrl, ...r } of rows) {
		// A no-rewrite licence (CC BY-ND) is printed as sent: never summarised, by any recipe.
		if (r.noRewrite) continue;
		const c = { ...r, tags: r.tags ?? [] };
		const recipe = recipes.find((x) => x.take(c));
		if (!recipe) continue;
		// Claimed only once a recipe takes it, so a copy no recipe wants can't hide one that it does.
		if (canonicalUrl) {
			if (seen.has(key(recipe.name, canonicalUrl))) continue;
			seen.add(key(recipe.name, canonicalUrl));
		}
		queue.push({ c, recipe });
	}
	return queue;
}

/**
 * Make up to `limit` digests. A page with nothing to read is marked skipped
 * and never retried. Failures are charged like the judge's: only when others
 * with the same recipe in the run worked, so an outage of the model, HN or
 * Exa (which only some recipes need) can't use up the newest entries. A skip
 * never reached the model, so it doesn't count as working. A recipe that fails
 * three times with nothing made is left for the next run; the others go on.
 */
export async function digestEntries(
	db: FeedsDb,
	recipes: Recipe[],
	{
		fetchers = { hnThread, fetchArticle },
		writer = write,
		now = () => new Date(),
		limit = DIGEST_BATCH,
		budgetMs = BUDGET_MS
	}: {
		fetchers?: Fetchers;
		writer?: Write;
		now?: () => Date;
		limit?: number;
		budgetMs?: number;
	} = {}
): Promise<DigestRun> {
	const started = Date.now();
	const run: DigestRun = { made: 0, skipped: 0, failed: 0, gaveUp: 0, down: [] };
	const failed: { id: number; tries: number; recipe: string }[] = [];
	const worked = new Set<string>();
	const isDown = (name: string) =>
		!worked.has(name) && failed.filter((f) => f.recipe === name).length >= OUTAGE_AFTER;
	for (const { c, recipe } of digestQueue(db, recipes, now())) {
		if (run.made + run.skipped + run.failed >= limit) break;
		if (Date.now() - started > budgetMs) break;
		if (isDown(recipe.name)) continue;
		try {
			const body =
				db.select({ body: feedEntry.body }).from(feedEntry).where(eq(feedEntry.id, c.id)).get()
					?.body ?? null;
			const got = await recipe.gather(c, body, fetchers);
			if ('skip' in got) {
				db.update(feedEntry)
					.set({ digestBy: `${recipe.name} · skip: ${got.skip}` })
					.where(eq(feedEntry.id, c.id))
					.run();
				run.skipped++;
				continue;
			}
			const out = await writer(recipe.prompt, got.text, recipe.model);
			const longer = got.article && got.article.length > (body?.length ?? 0);
			db.update(feedEntry)
				.set({
					digest: out.text,
					digestBy: `${recipe.name} · ${out.model}`,
					...(longer
						? {
								body: got.article!.slice(0, BODY_CHARS),
								// Exa stops at PAGE_CHARS, so a page that long was cut.
								bodyTruncated: got.article!.length >= Math.min(PAGE_CHARS, BODY_CHARS)
							}
						: {})
				})
				.where(eq(feedEntry.id, c.id))
				.run();
			run.made++;
			worked.add(recipe.name);
		} catch (err) {
			logErr('feeds', `digest: ${recipe.name} entry ${c.id} (${c.title.slice(0, 60)}) failed`, err);
			failed.push({ id: c.id, tries: c.digestTries + 1, recipe: recipe.name });
			run.failed++;
		}
	}
	for (const { id, tries, recipe } of failed) {
		if (!worked.has(recipe)) continue;
		db.update(feedEntry).set({ digestTries: tries }).where(eq(feedEntry.id, id)).run();
		if (tries >= MAX_TRIES) run.gaveUp++;
	}
	run.down = recipes.map((r) => r.name).filter(isDown);
	return run;
}
