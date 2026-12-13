import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vitest';
import { openFeedsDb } from './db.ts';
import { findNews } from './read.ts';
import { feed, feedEntry } from './schema.ts';

const NOW = new Date('2026-12-09T08:00:00Z');
const ago = (days: number) => new Date(NOW.getTime() - days * 86_400_000);

function seed() {
	const db = openFeedsDb(':memory:');
	const ai = db
		.insert(feed)
		.values({ url: 'https://karpathy.example/feed', title: 'karpathy', topic: 'ai' })
		.returning()
		.get().id;
	const hn = db
		.insert(feed)
		.values({ url: 'https://hnrss.org/best', title: 'HN', topic: 'tech' })
		.returning()
		.get().id;
	const add = (
		feedId: number,
		guid: string,
		title: string,
		extra: Partial<typeof feedEntry.$inferInsert> = {}
	) =>
		db
			.insert(feedEntry)
			.values({ feedId, guid, title, seenAt: NOW, publishedAt: ago(1), ...extra })
			.run();
	add(ai, 'k1', 'Goals for 2026', {
		pickP: 0.9,
		body: 'My yearly goals.',
		canonicalUrl: 'https://k.example/goals',
		tags: ['ai'],
		digest: 'Karpathy sets goals.'
	});
	add(ai, 'k0', 'Old goals post', { publishedAt: ago(200), body: 'Goals from last year.' });
	add(hn, 'h1', 'Goals for 2026 (HN)', { pickP: 0.95, canonicalUrl: 'https://k.example/goals' });
	add(hn, 'h2', 'A weak link post', { pickP: 0.1 });
	add(hn, 'h3', 'Unjudged one', { tags: ['maths'] });
	return db;
}

describe('findNews', () => {
	it('lists best first, unjudged as middling, the same story once', () => {
		const titles = findNews(seed(), {}, NOW).map((i) => i.title);
		expect(titles).toEqual(['Goals for 2026 (HN)', 'Unjudged one', 'A weak link post']);
	});

	it('keeps the digest when the copy that has it is not the one listed', () => {
		const top = findNews(seed(), {}, NOW)[0];
		expect(top).toMatchObject({ title: 'Goals for 2026 (HN)', digest: 'Karpathy sets goals.' });
	});

	it("prefers the HN copy's digest, which has the thread's view too", () => {
		const db = seed();
		db.update(feedEntry)
			.set({
				digest: 'Goals, and HN doubts them.',
				discussionUrl: 'https://hn.example/1',
				pickP: 0.2
			})
			.where(eq(feedEntry.guid, 'h1'))
			.run();
		const item = findNews(db, {}, NOW).find((i) => i.title === 'Goals for 2026');
		expect(item?.digest).toBe('Goals, and HN doubts them.');
	});

	it('drops the digest when either copy is no-rewrite', () => {
		const db = seed();
		db.update(feed).set({ noRewrite: true }).where(eq(feed.title, 'HN')).run();
		expect(findNews(db, {}, NOW)[0]).toMatchObject({ noRewrite: true, digest: null });
	});

	it('filters by topic, tag and words, including the blog name, and reaches back by days', () => {
		const db = seed();
		expect(findNews(db, { topic: 'ai' }, NOW).map((i) => i.title)).toEqual(['Goals for 2026']);
		expect(findNews(db, { tag: 'maths' }, NOW).map((i) => i.title)).toEqual(['Unjudged one']);
		expect(findNews(db, { query: 'karpathy goals', days: 365 }, NOW).map((i) => i.title)).toEqual([
			'Goals for 2026',
			'Old goals post'
		]);
	});
});

describe('feedStatus', () => {
	it('counts each feed’s entries', async () => {
		const { feedStatus } = await import('./read.ts');
		expect(feedStatus(seed()).map((f) => [f.title, f.entries])).toEqual([
			['karpathy', 2],
			['HN', 3]
		]);
	});
});
