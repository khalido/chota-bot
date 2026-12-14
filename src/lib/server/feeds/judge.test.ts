import { describe, expect, it, vi } from 'vitest';
import type { Decide } from './judge.ts';

vi.mock('#lib/server/log.ts', () => import('#lib/server/log.mock.ts'));
const { openFeedsDb } = await import('./db.ts');
const { feed, feedEntry } = await import('./schema.ts');
const { judgeEntries, MAX_ATTEMPTS, QUESTIONS, QUESTIONS_HASH, tagsFrom } =
	await import('./judge.ts');

const NOW = new Date('2026-12-09T08:10:00Z');

function seed(n: number) {
	const db = openFeedsDb(':memory:');
	const { id } = db
		.insert(feed)
		.values({ url: 'https://example.com/feed', topic: 'science', audience: 'kids' })
		.returning()
		.get();
	for (let i = 0; i < n; i++) {
		db.insert(feedEntry)
			.values({
				feedId: id,
				guid: `g${i}`,
				title: `Story ${i}`,
				summary: 'A finding.',
				// One sync run: the same seenAt, inserted newest-published first.
				seenAt: NOW,
				publishedAt: new Date(NOW.getTime() - (i + 1) * 3_600_000)
			})
			.run();
	}
	return db;
}

describe('judgeEntries', () => {
	it('asks worth and every tag in one call, and stores the verdict', async () => {
		const db = seed(1);
		const decide = vi.fn<Decide>(async () => ({
			probabilities: { worth: 0.82, 'tag:science': 0.9, 'tag:space': 0.75, 'tag:politics': 0.1 },
			model: 'jev-1.14.0'
		}));
		const run = await judgeEntries(db, { decide, now: () => NOW });
		expect(run).toEqual({ judged: 1, failed: 0, gaveUp: 0, left: 0 });
		expect(Object.keys(decide.mock.calls[0][3])).toEqual(Object.keys(QUESTIONS));
		expect(decide.mock.calls[0][2]).toMatchObject({ audience: 'kids', title: 'Story 0' });
		expect(db.select().from(feedEntry).get()).toMatchObject({
			pickP: 0.82,
			pickModel: 'jev-1.14.0',
			pickHash: QUESTIONS_HASH,
			tags: ['science', 'space'],
			judgedAt: NOW
		});
	});

	it('takes the newest first, at most the batch size', async () => {
		const db = seed(5);
		const seen: string[] = [];
		const decide = vi.fn(async (_l: string, _m: string, state: Record<string, unknown>) => {
			seen.push(String(state.title));
			return { probabilities: { worth: 0.5 }, model: 'jev' };
		});
		const run = await judgeEntries(db, { decide, limit: 2 });
		expect(seen).toEqual(['Story 0', 'Story 1']);
		expect(run.left).toBe(3);
	});

	it('stops and charges nothing when Jev is down', async () => {
		const db = seed(6);
		const decide = vi.fn<Decide>(async () => {
			throw new Error('Service temporarily unavailable');
		});
		for (let i = 0; i < 5; i++) {
			const run = await judgeEntries(db, { decide });
			expect(run).toMatchObject({ judged: 0, failed: 3, gaveUp: 0, left: 6 });
		}
		expect(
			db
				.select()
				.from(feedEntry)
				.all()
				.every((e) => e.judgeAttempts === 0)
		).toBe(true);
	});

	it('charges an entry that fails while others pass, and gives up after the last attempt', async () => {
		const db = seed(2);
		const decide = vi.fn<Decide>(async (_l, _m, state) => {
			if (state.title === 'Story 0') throw new Error('bad entry');
			return { probabilities: { worth: 0.5 }, model: 'jev' };
		});
		const first = await judgeEntries(db, { decide });
		expect(first).toMatchObject({ judged: 1, failed: 1, gaveUp: 0, left: 1 });
		// Story 1 is judged now; Story 0 fails alone, which looks like an outage, so add a fresh entry each run.
		let runs = 1;
		while (runs < MAX_ATTEMPTS) {
			db.insert(feedEntry)
				.values({ feedId: 1, guid: `extra${runs}`, title: `Extra ${runs}`, seenAt: NOW })
				.run();
			const run = await judgeEntries(db, { decide });
			runs++;
			expect(run.gaveUp).toBe(runs === MAX_ATTEMPTS ? 1 : 0);
		}
		expect(await judgeEntries(db, { decide })).toMatchObject({ judged: 0, failed: 0, left: 0 });
	});

	it('stops starting calls once the time budget is spent', async () => {
		const db = seed(3);
		const decide = vi.fn<Decide>(async () => {
			await new Promise((r) => setTimeout(r, 300));
			return { probabilities: { worth: 0.5 }, model: 'jev' };
		});
		const run = await judgeEntries(db, { decide, budgetMs: 200 });
		expect(run.judged).toBe(1);
		expect(run.left).toBe(2);
	});
});

describe('tagsFrom', () => {
	it('keeps tags at or above the threshold, strongest first, and never "worth"', () => {
		expect(tagsFrom({ worth: 0.99, 'tag:a': 0.7, 'tag:b': 0.95, 'tag:c': 0.69 })).toEqual([
			'b',
			'a'
		]);
	});
});
