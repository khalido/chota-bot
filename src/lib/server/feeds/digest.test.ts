import { describe, expect, it, vi } from 'vitest';
import type { Fetchers, Recipe, Write } from './digest.ts';

vi.mock('#lib/server/log.ts', () => import('#lib/server/log.mock.ts'));
const { openFeedsDb } = await import('./db.ts');
const { feed, feedEntry } = await import('./schema.ts');
const { digestEntries, digestQueue, gatherArticle, gatherThread, MAX_TRIES } =
	await import('./digest.ts');

const NOW = new Date('2026-12-10T01:20:00Z');
const HOUR = 3_600_000;
const LONG = 'A real article. '.repeat(100);

type Row = Partial<typeof feedEntry.$inferInsert> & { feedUrl?: string };

function seed(rows: Row[]) {
	const db = openFeedsDb(':memory:');
	const feeds = new Map<string, number>();
	rows.forEach(({ feedUrl = 'https://example.com/feed', ...r }, i) => {
		let feedId = feeds.get(feedUrl);
		if (!feedId) {
			feedId = db
				.insert(feed)
				.values({ url: feedUrl, topic: 'ai', audience: 'ko' })
				.returning()
				.get().id;
			feeds.set(feedUrl, feedId);
		}
		db.insert(feedEntry)
			.values({
				feedId,
				guid: `g${i}`,
				title: `Story ${i}`,
				link: `https://example.com/${i}`,
				seenAt: NOW,
				publishedAt: new Date(NOW.getTime() - (i + 1) * HOUR),
				judgedAt: NOW,
				pickP: 0.8,
				...r
			})
			.run();
	});
	return db;
}

const all: Recipe = {
	name: 'all',
	take: () => true,
	gather: async (c) => ({ text: c.title }),
	prompt: 'P',
	model: 'm1'
};
const writer = vi.fn<Write>(async (_p, text) => ({ text: `digest of ${text}`, model: 'm1' }));
const fetchers = (over: Partial<Fetchers> = {}): Fetchers => ({
	hnThread: vi.fn(),
	fetchArticle: vi.fn(async () => LONG),
	...over
});

describe('digestQueue', () => {
	it('takes recent judged entries with no digest, newest first, with the first recipe that fits', () => {
		const db = seed([
			{ title: 'new' },
			{ title: 'unjudged', judgedAt: null },
			{ title: 'done', digestBy: 'all · m1' },
			{ title: 'given up', digestTries: MAX_TRIES },
			{ title: 'old', publishedAt: new Date(NOW.getTime() - 5 * 24 * HOUR) },
			{ title: 'second' }
		]);
		const never: Recipe = { ...all, name: 'never', take: () => false };
		const q = digestQueue(db, [never, all], NOW);
		expect(q.map((x) => [x.c.title, x.recipe.name])).toEqual([
			['new', 'all'],
			['second', 'all']
		]);
	});

	it('gives the same story from two feeds one digest', () => {
		const db = seed([
			{ title: 'here', canonicalUrl: 'https://a.com/x' },
			{ title: 'again', canonicalUrl: 'https://a.com/x', feedUrl: 'https://b.com/feed' },
			{ title: 'done elsewhere', canonicalUrl: 'https://a.com/y' },
			{ title: 'written', canonicalUrl: 'https://a.com/y', digest: 'd', digestBy: 'all · m1' }
		]);
		expect(digestQueue(db, [all], NOW).map((x) => x.c.title)).toEqual(['here']);
	});

	it('still gives HN its thread digest when another recipe wrote up the post', () => {
		const db = seed([
			{ title: 'on HN', canonicalUrl: 'https://a.com/y', feedUrl: 'https://hnrss.org/best' },
			{ title: 'blog', canonicalUrl: 'https://a.com/y', digest: 'd', digestBy: 'brief · m1' }
		]);
		const hn: Recipe = { ...all, name: 'hn', take: (c) => c.feedUrl.includes('hnrss') };
		expect(digestQueue(db, [hn], NOW).map((x) => x.c.title)).toEqual(['on HN']);
	});

	it('lets a later copy have the story when no recipe wants the newer one', () => {
		const db = seed([
			{ title: 'unwanted copy', canonicalUrl: 'https://a.com/x', pickP: 0.1 },
			{ title: 'wanted copy', canonicalUrl: 'https://a.com/x', feedUrl: 'https://b.com/feed' }
		]);
		const picky: Recipe = { ...all, take: (c) => (c.pickP ?? 0) > 0.5 };
		expect(digestQueue(db, [picky], NOW).map((x) => x.c.title)).toEqual(['wanted copy']);
	});

	it('never summarises a no-rewrite feed', () => {
		const db = seed([{ title: 'as sent' }]);
		db.update(feed).set({ noRewrite: true }).run();
		expect(digestQueue(db, [all], NOW)).toEqual([]);
	});
});

describe('digestEntries', () => {
	it('stores the digest and who wrote it', async () => {
		const db = seed([{}]);
		const run = await digestEntries(db, [all], { writer, now: () => NOW });
		expect(run).toEqual({ made: 1, skipped: 0, failed: 0, gaveUp: 0, down: [] });
		expect(db.select().from(feedEntry).get()).toMatchObject({
			digest: 'digest of Story 0',
			digestBy: 'all · m1'
		});
	});

	it('marks a skip so it is never retried', async () => {
		const db = seed([{}]);
		const skip: Recipe = { ...all, gather: async () => ({ skip: '12 comments' }) };
		const run = await digestEntries(db, [skip], { writer, now: () => NOW });
		expect(run.skipped).toBe(1);
		expect(db.select().from(feedEntry).get()?.digestBy).toBe('all · skip: 12 comments');
		expect(digestQueue(db, [skip], NOW)).toEqual([]);
	});

	it('keeps a fetched article when it is longer than the stored body', async () => {
		const db = seed([{ body: 'teaser' }]);
		const withArticle: Recipe = { ...all, gather: async () => ({ text: 'x', article: LONG }) };
		await digestEntries(db, [withArticle], { writer, now: () => NOW });
		expect(db.select().from(feedEntry).get()?.body).toBe(LONG);
	});

	it('charges nothing during an outage', async () => {
		const db = seed([{}, {}, {}, {}]);
		const down = vi.fn<Write>(async () => {
			throw new Error('503');
		});
		const run = await digestEntries(db, [all], { writer: down, now: () => NOW });
		expect(run).toMatchObject({ made: 0, failed: 3 });
		expect(down).toHaveBeenCalledTimes(3);
		expect(
			db
				.select()
				.from(feedEntry)
				.all()
				.every((r) => r.digestTries === 0)
		).toBe(true);
	});

	it('charges a failure when others in the run worked', async () => {
		const db = seed([{ title: 'bad' }, {}]);
		const picky = vi.fn<Write>(async (_p, text) => {
			if (text === 'bad') throw new Error('too long');
			return { text: 'ok', model: 'm1' };
		});
		const run = await digestEntries(db, [all], { writer: picky, now: () => NOW });
		expect(run).toMatchObject({ made: 1, failed: 1 });
		const bad = db
			.select()
			.from(feedEntry)
			.all()
			.find((r) => r.title === 'bad');
		expect(bad).toMatchObject({ digestTries: 1, digestBy: null });
	});

	it('charges a failure only when the same recipe worked for others', async () => {
		const db = seed([{ title: 'thread' }, { title: 'post' }]);
		const hn: Recipe = {
			...all,
			name: 'hn',
			take: (c) => c.title === 'thread',
			gather: async () => {
				throw new Error('HN: HTTP 503');
			}
		};
		const run = await digestEntries(db, [hn, all], { writer, now: () => NOW });
		expect(run).toMatchObject({ made: 1, failed: 1 });
		const thread = db
			.select()
			.from(feedEntry)
			.all()
			.find((r) => r.title === 'thread');
		expect(thread?.digestTries).toBe(0);
	});

	it('leaves a recipe that is down and goes on with the others, up to the limit', async () => {
		const db = seed([...Array(5).fill({ title: 'thread' }), {}, {}, {}]);
		const gather = vi.fn(async () => {
			throw new Error('HN: HTTP 503');
		});
		const hn: Recipe = { ...all, name: 'hn', take: (c) => c.title === 'thread', gather };
		const run = await digestEntries(db, [hn, all], { writer, now: () => NOW, limit: 5 });
		expect(gather).toHaveBeenCalledTimes(3);
		expect(run).toMatchObject({ made: 2, failed: 3, down: ['hn'] });
	});

	it('does not take a skip as proof the model is up', async () => {
		const db = seed([{ title: 'stub' }, { title: 'fine' }]);
		const some: Recipe = {
			...all,
			gather: async (c) => (c.title === 'stub' ? { skip: 'too little text' } : { text: 'x' })
		};
		const down: Write = async () => {
			throw new Error('503');
		};
		const run = await digestEntries(db, [some], { writer: down, now: () => NOW });
		expect(run).toMatchObject({ made: 0, skipped: 1, failed: 1 });
		const rows = db.select().from(feedEntry).all();
		expect(rows.find((r) => r.title === 'fine')?.digestTries).toBe(0);
	});
});

const cand = {
	id: 1,
	title: 'T',
	link: 'https://example.com/a',
	summary: '',
	discussionUrl: 'https://news.ycombinator.com/item?id=123',
	tags: [],
	pickP: 0.8,
	feedTitle: 'Blog',
	feedUrl: 'https://example.com/feed',
	topic: 'ai',
	audience: 'ko',
	noRewrite: false,
	digestTries: 0
};
const thread = {
	title: 'T',
	url: 'https://example.com/a',
	points: 500,
	comments: 120,
	text: '',
	thread: 'alice: great\n  bob: no'
};

describe('gatherArticle', () => {
	it('uses a full feed body without fetching', async () => {
		const f = fetchers();
		const got = await gatherArticle(cand, LONG, f);
		expect(f.fetchArticle).not.toHaveBeenCalled();
		expect(got).toMatchObject({ article: undefined });
	});

	it('fetches when the body is a teaser, and skips a page with no text', async () => {
		const f = fetchers({ fetchArticle: vi.fn(async () => '') });
		expect(await gatherArticle(cand, 'teaser', f)).toEqual({ skip: 'too little text' });
		expect(f.fetchArticle).toHaveBeenCalledWith('https://example.com/a');
	});
});

describe('gatherThread', () => {
	it('reads the article and the comments', async () => {
		const f = fetchers({ hnThread: vi.fn(async () => thread) });
		const got = await gatherThread(80)(cand, null, f);
		expect(f.hnThread).toHaveBeenCalledWith('123');
		expect('text' in got && got.text).toContain('120 comments');
		expect('text' in got && got.text).toContain('bob: no');
	});

	it('skips a quiet thread', async () => {
		const f = fetchers({ hnThread: vi.fn(async () => ({ ...thread, comments: 30 })) });
		expect(await gatherThread(80)(cand, null, f)).toEqual({ skip: '30 comments' });
	});

	it('goes on the comments alone when the article is blocked', async () => {
		const f = fetchers({
			hnThread: vi.fn(async () => thread),
			fetchArticle: vi.fn(async () => 'Subscribe to read on.')
		});
		const got = await gatherThread(80)(cand, null, f);
		expect('text' in got && got.text).toContain("couldn't be read");
		expect(got).toMatchObject({ article: undefined });
	});

	it('sends no empty article for an Ask HN with no text', async () => {
		const f = fetchers({ hnThread: vi.fn(async () => ({ ...thread, url: null, text: '' })) });
		const got = await gatherThread(80)(cand, null, f);
		expect('text' in got && got.text).not.toMatch(/Article|Post:/);
		expect(f.fetchArticle).not.toHaveBeenCalled();
	});
});
