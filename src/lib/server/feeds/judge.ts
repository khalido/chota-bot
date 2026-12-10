/**
 * Jev on each new feed entry (docs/feeds.md § Judge): one call asks "worth
 * showing?" and every tag in `decisions/feed-pick.json` together. Every
 * probability is stored on the row with the model and the questions' hash,
 * so a threshold can move without asking again. Kept apart from fetching
 * (KO, 9 Dec) so the judging can change on its own.
 */
import { and, asc, count, desc, eq, isNull, lt, sql } from 'drizzle-orm';
import { logErr } from '#lib/server/log.ts';
import spec from '#lib/server/decisions/feed-pick.json';
import { decideBooleans, questionsHash, type Question } from '#lib/server/decide.ts';
import type { FeedsDb } from './db.ts';
import { feed, feedEntry } from './schema.ts';

/** Entries judged per run, newest first; the rest wait for the next. */
export const JUDGE_BATCH = 150;
/** A Jev failure is retried next run; after this many the entry is left unjudged. */
export const MAX_ATTEMPTS = 3;
/** Failures in a row, with no success yet, that mean Jev is down: stop the run. */
const OUTAGE_AFTER = 3;
/** Stop starting new calls after this, well under the scheduler's 10-minute cap. */
const BUDGET_MS = 6 * 60_000;
/** How much of the body Jev sees. */
const BODY_CHARS = 1_500;

type Boolean = Question & { type: 'boolean' };

export const QUESTIONS: Record<string, Boolean> = {
	worth: { type: 'boolean', instructions: `${spec.instructions} ${spec.worth}` },
	...Object.fromEntries(
		Object.entries(spec.tags).map(([tag, meaning]) => [
			`tag:${tag}`,
			{
				type: 'boolean',
				instructions: `${spec.instructions} Tag "${tag}": ${meaning}`
			} satisfies Boolean
		])
	)
};
export const QUESTIONS_HASH = questionsHash(QUESTIONS);

export type Decide = typeof decideBooleans;

export interface JudgeRun {
	judged: number;
	failed: number;
	gaveUp: number;
	left: number;
}

/** The tags at or above the threshold, strongest first. */
export function tagsFrom(
	probabilities: Record<string, number>,
	threshold = spec.threshold
): string[] {
	return Object.entries(probabilities)
		.filter(([key, p]) => key.startsWith('tag:') && p >= threshold)
		.sort((a, b) => b[1] - a[1])
		.map(([key]) => key.slice(4));
}

/**
 * Judge up to `JUDGE_BATCH` unjudged entries, newest published first. Never
 * throws for one entry. A failure counts against an entry only when others in
 * the same run were judged: when Jev is down (three failures in a row and no
 * success), the run stops and nothing is charged, so an outage can't use up
 * the newest entries' attempts. Stops at `budgetMs`, under the job's cap.
 */
export async function judgeEntries(
	db: FeedsDb,
	{
		decide = decideBooleans,
		now = () => new Date(),
		limit = JUDGE_BATCH,
		budgetMs = BUDGET_MS
	}: { decide?: Decide; now?: () => Date; limit?: number; budgetMs?: number } = {}
): Promise<JudgeRun> {
	const started = Date.now();
	const waiting = and(
		isNull(feedEntry.judgedAt),
		isNull(feedEntry.expiredAt),
		lt(feedEntry.judgeAttempts, MAX_ATTEMPTS)
	);
	const rows = db
		.select({ entry: feedEntry, feed })
		.from(feedEntry)
		.innerJoin(feed, eq(feed.id, feedEntry.feedId))
		.where(waiting)
		.orderBy(desc(sql`coalesce(${feedEntry.publishedAt}, ${feedEntry.seenAt})`), asc(feedEntry.id))
		.limit(limit)
		.all();
	const run: JudgeRun = { judged: 0, failed: 0, gaveUp: 0, left: 0 };
	const failed: { id: number; attempts: number }[] = [];
	let inARow = 0;
	for (const { entry, feed: f } of rows) {
		if (Date.now() - started > budgetMs) break;
		if (run.judged === 0 && inARow >= OUTAGE_AFTER) break;
		const state = {
			feed: f.title ?? f.url,
			topic: f.topic,
			audience: f.audience,
			title: entry.title,
			summary: entry.summary,
			opening: entry.body?.slice(0, BODY_CHARS) ?? ''
		};
		try {
			const { probabilities, model } = await decide('feed-pick', spec.model, state, QUESTIONS);
			if (probabilities.worth === undefined) throw new Error('no answer to "worth"');
			db.update(feedEntry)
				.set({
					pickP: probabilities.worth,
					pickModel: model,
					pickHash: QUESTIONS_HASH,
					judgement: probabilities,
					tags: tagsFrom(probabilities),
					judgedAt: now(),
					judgeAttempts: entry.judgeAttempts + 1
				})
				.where(eq(feedEntry.id, entry.id))
				.run();
			run.judged++;
			inARow = 0;
		} catch (err) {
			logErr('feeds', `judge: entry ${entry.id} (${entry.title.slice(0, 60)}) failed`, err);
			failed.push({ id: entry.id, attempts: entry.judgeAttempts + 1 });
			run.failed++;
			inARow++;
		}
	}
	// Charge the failures only when Jev was answering: then it's the entry, not an outage.
	if (run.judged > 0) {
		for (const { id, attempts } of failed) {
			db.update(feedEntry).set({ judgeAttempts: attempts }).where(eq(feedEntry.id, id)).run();
			if (attempts >= MAX_ATTEMPTS) run.gaveUp++;
		}
	}
	run.left = db.select({ n: count() }).from(feedEntry).where(waiting).get()?.n ?? 0;
	return run;
}
