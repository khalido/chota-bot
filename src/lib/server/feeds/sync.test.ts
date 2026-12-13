import { describe, expect, it } from 'vitest';
import { eq } from 'drizzle-orm';
import { openFeedsDb } from './db.ts';
import { canonicalUrl, feedRows, htmlToText, MAX_ITEMS } from './parse.ts';
import { feed, feedEntry } from './schema.ts';
import { backoffUntil, expireOld, KEEP_DAYS, staleFeeds, syncFeeds } from './sync.ts';

const NOW = new Date('2026-12-09T08:00:00Z');
const DAY = 86_400_000;

const rss = (items: string) => `<?xml version="1.0"?>
<rss version="2.0" xmlns:media="http://search.yahoo.com/mrss/" xmlns:content="http://purl.org/rss/1.0/modules/content/">
<channel><title>Test RSS</title><link>https://example.com/</link>${items}</channel></rss>`;

const item = (n: number, extra = '') => `<item>
<title>Story ${n}</title><link>https://example.com/s/${n}?utm_source=rss</link>
<guid>s${n}</guid><pubDate>${new Date(NOW.getTime() - n * 3_600_000).toUTCString()}</pubDate>
<description>&lt;p&gt;Short &lt;b&gt;one&lt;/b&gt;.&lt;/p&gt;&lt;p&gt;Two.&lt;/p&gt;</description>${extra}</item>`;

const atom = `<?xml version="1.0"?>
<feed xmlns="http://www.w3.org/2005/Atom"><title>Test Atom</title>
<entry><id>tag:a,1</id><title>Atom one</title><link href="/posts/1"/>
<updated>2026-12-08T10:00:00Z</updated><summary type="html">${'x'.repeat(1200)}</summary></entry>
</feed>`;

/** A fetch that answers from a map of URL → (request) → Response. */
function stubFetch(routes: Record<string, (init?: RequestInit) => Response>): typeof fetch {
	return (async (input: RequestInfo | URL, init?: RequestInit) => {
		const url = String(input);
		const route = routes[url];
		if (!route) return new Response('nope', { status: 404 });
		return route(init);
	}) as typeof fetch;
}

const xml = (body: string, headers: Record<string, string> = {}) =>
	new Response(body, { status: 200, headers: { 'content-type': 'application/xml', ...headers } });

describe('parse', () => {
	it('turns HTML into plain text with breaks between blocks', () => {
		expect(htmlToText('<p>Short <b>one</b>.</p><p>Two.</p><script>x()</script>')).toBe(
			'Short one.\nTwo.'
		);
	});

	it('strips tracking parameters from links', () => {
		expect(canonicalUrl('https://Example.com/a?utm_source=x&id=2#top')).toBe(
			'https://example.com/a?id=2'
		);
	});

	it('keeps the newest items only, and none older than the cutoff', () => {
		const many = rss(Array.from({ length: 80 }, (_, i) => item(i + 1)).join(''));
		const { rows } = feedRows(many, { id: 1, url: 'https://example.com/feed' }, NOW, new Date(0));
		expect(rows).toHaveLength(MAX_ITEMS);
		expect(rows[0].title).toBe('Story 1');
		const recent = feedRows(
			many,
			{ id: 1, url: 'https://example.com/feed' },
			NOW,
			new Date(NOW.getTime() - 10 * 3_600_000)
		);
		expect(recent.rows.map((r) => r.guid)).toEqual(
			Array.from({ length: 10 }, (_, i) => `s${i + 1}`)
		);
	});

	it('reads the picture from media:thumbnail, then from the HTML', () => {
		const withThumb = rss(item(1, '<media:thumbnail url="https://img.example.com/1.jpg"/>'));
		const inHtml = rss(
			item(
				2,
				'<content:encoded>&lt;p&gt;Hi&lt;img src="https://img.example.com/2.jpg"&gt;&lt;/p&gt;</content:encoded>'
			)
		);
		const feedRef = { id: 1, url: 'https://example.com/feed' };
		expect(feedRows(withThumb, feedRef, NOW, new Date(0)).rows[0].imageUrl).toBe(
			'https://img.example.com/1.jpg'
		);
		expect(feedRows(inHtml, feedRef, NOW, new Date(0)).rows[0].imageUrl).toBe(
			'https://img.example.com/2.jpg'
		);
	});

	it('treats a long description with no content as the full text, and resolves a relative link', () => {
		const { rows } = feedRows(
			atom,
			{ id: 1, url: 'https://blog.example.com/feed.atom' },
			NOW,
			new Date(0)
		);
		expect(rows[0].link).toBe('https://blog.example.com/posts/1');
		expect(rows[0].body).toHaveLength(1200);
		expect(rows[0].summary?.length).toBeLessThanOrEqual(500);
	});

	it('stores a date in the future as when it was seen', () => {
		const future = rss(
			`<item><title>Ahead</title><guid>f1</guid><link>https://example.com/f</link><pubDate>${new Date(NOW.getTime() + 5 * 3_600_000).toUTCString()}</pubDate></item>`
		);
		expect(
			feedRows(future, { id: 1, url: 'https://example.com/feed' }, NOW, new Date(0)).rows[0]
				.publishedAt
		).toEqual(NOW);
	});

	it('pulls the HN discussion out of an hnrss description', () => {
		const hn = rss(
			`<item><title>Show HN</title><guid>h1</guid><link>https://site.example/</link><description>&lt;a href="https://news.ycombinator.com/item?id=123"&gt;Comments&lt;/a&gt;</description></item>`
		);
		expect(
			feedRows(hn, { id: 1, url: 'https://hnrss.org/best' }, NOW, new Date(0)).rows[0].discussionUrl
		).toBe('https://news.ycombinator.com/item?id=123');
		// A blog post crediting HN isn't the thread.
		expect(
			feedRows(hn, { id: 2, url: 'https://blog.example/feed' }, NOW, new Date(0)).rows[0]
				.discussionUrl
		).toBeNull();
	});

	it("reads HN's search API", () => {
		const hits = [
			{
				objectID: '7',
				title: 'A story',
				url: 'https://a.example/x',
				author: 'alice',
				points: 178,
				num_comments: 102,
				created_at: NOW.toISOString()
			},
			{ objectID: '8', title: 'Ask HN: Books?', story_text: 'Which <i>ones</i>?' }
		];
		const url = 'https://hn.algolia.com/api/v1/search_by_date?tags=story';
		const { title, rows } = feedRows(JSON.stringify({ hits }), { id: 1, url }, NOW, new Date(0));
		expect(title).toBe('Hacker News');
		expect(rows[0]).toMatchObject({
			title: 'A story',
			link: 'https://a.example/x',
			publishedAt: NOW,
			discussionUrl: 'https://news.ycombinator.com/item?id=7'
		});
		expect(rows[1]).toMatchObject({
			link: 'https://news.ycombinator.com/item?id=8',
			discussionUrl: 'https://news.ycombinator.com/item?id=8'
		});
		expect(rows[1].summary).toContain('Which ones?');
	});
});

describe('syncFeeds', () => {
	const config = [
		{ url: 'https://example.com/feed', topic: 'science' as const },
		{ url: 'https://blog.example.com/feed.atom', topic: 'ai' as const, for: 'ko' as const }
	];

	it('inserts new entries once, then sends the ETag and takes a 304', async () => {
		const db = openFeedsDb(':memory:');
		let sentEtag: string | undefined;
		const fetchFn = stubFetch({
			'https://example.com/feed': (init) => {
				sentEtag = (init?.headers as Record<string, string>)['if-none-match'];
				return sentEtag === '"v1"'
					? new Response(null, { status: 304 })
					: xml(rss(item(1) + item(2)), { etag: '"v1"' });
			},
			'https://blog.example.com/feed.atom': () => xml(atom)
		});
		const first = await syncFeeds(db, config, { fetch: fetchFn, now: () => NOW });
		expect(first).toMatchObject({ feeds: 2, inserted: 3, failed: 0 });
		const second = await syncFeeds(db, config, { fetch: fetchFn, now: () => NOW });
		expect(sentEtag).toBe('"v1"');
		// The Atom feed sends no ETag: it's read again and its entry isn't inserted twice.
		expect(second).toMatchObject({ inserted: 0, unchanged: 1 });
		expect(db.select().from(feedEntry).all()).toHaveLength(3);
		expect(db.select().from(feed).where(eq(feed.url, config[1].url)).get()).toMatchObject({
			topic: 'ai',
			audience: 'ko'
		});
	});

	it('follows a redirect and remembers where it ended up', async () => {
		const db = openFeedsDb(':memory:');
		const fetchFn = stubFetch({
			'https://example.com/feed': () =>
				new Response(null, { status: 301, headers: { location: 'https://new.example.com/rss' } }),
			'https://new.example.com/rss': () => xml(rss(item(1))),
			'https://blog.example.com/feed.atom': () => xml(atom)
		});
		await syncFeeds(db, config, { fetch: fetchFn, now: () => NOW });
		expect(db.select().from(feed).where(eq(feed.url, config[0].url)).get()?.finalUrl).toBe(
			'https://new.example.com/rss'
		);
	});

	it('records a failing feed, backs it off, and carries on with the rest', async () => {
		const db = openFeedsDb(':memory:');
		const fetchFn = stubFetch({
			'https://example.com/feed': () => new Response('down', { status: 503 }),
			'https://blog.example.com/feed.atom': () => xml(atom)
		});
		let run;
		for (let i = 0; i < 3; i++)
			run = await syncFeeds(db, config, { fetch: fetchFn, now: () => NOW });
		expect(run).toMatchObject({ failed: 1, inserted: 0 });
		const bad = db.select().from(feed).where(eq(feed.url, config[0].url)).get()!;
		expect(bad).toMatchObject({ consecutiveFailures: 3, lastError: '503' });
		expect(bad.nextFetchAt!.getTime() - NOW.getTime()).toBe(2 * 3_600_000);
		const fourth = await syncFeeds(db, config, { fetch: fetchFn, now: () => NOW });
		expect(fourth.waiting).toBe(1);
	});

	it('refuses a body past the size cap', async () => {
		const db = openFeedsDb(':memory:');
		const fetchFn = stubFetch({
			'https://example.com/feed': () => xml('x', { 'content-length': String(6 * 1024 * 1024) }),
			'https://blog.example.com/feed.atom': () => xml(atom)
		});
		const run = await syncFeeds(db, config, { fetch: fetchFn, now: () => NOW });
		expect(run.results.find((r) => r.url === config[0].url)?.error).toMatch(/too big/);
	});
});

describe('expiry and stale feeds', () => {
	it('takes the text of old entries and does not insert them again', async () => {
		const db = openFeedsDb(':memory:');
		const fetchFn = stubFetch({ 'https://example.com/feed': () => xml(rss(item(1))) });
		const cfg = [{ url: 'https://example.com/feed', topic: 'science' as const }];
		await syncFeeds(db, cfg, { fetch: fetchFn, now: () => NOW });
		const later = new Date(NOW.getTime() + (KEEP_DAYS + 1) * DAY);
		expect(expireOld(db, later)).toBe(1);
		// A year on, the feed still lists it (dated now: some feeds re-date old posts); the kept row stops a re-insert.
		const redated = stubFetch({
			'https://example.com/feed': () => xml(rss(item(1).replace(/<pubDate>.*<\/pubDate>/, '')))
		});
		db.update(feed).set({ etag: null }).run();
		const run = await syncFeeds(db, cfg, { fetch: redated, now: () => later });
		expect(run.inserted).toBe(0);
		expect(db.select().from(feedEntry).get()).toMatchObject({ summary: '', body: null });
	});

	it('lists a feed failing for two days, or one that never worked after five tries', async () => {
		const db = openFeedsDb(':memory:');
		const urls = ['https://a.example/feed', 'https://b.example/feed'];
		const ok = stubFetch({ [urls[0]]: () => xml(rss(item(1))) });
		await syncFeeds(
			db,
			urls.map((url) => ({ url, topic: 'tech' as const })),
			{ fetch: ok, now: () => NOW }
		);
		const down = stubFetch({});
		for (let i = 0; i < 5; i++) {
			db.update(feed).set({ nextFetchAt: null }).run();
			await syncFeeds(
				db,
				urls.map((url) => ({ url, topic: 'tech' as const })),
				{
					fetch: down,
					now: () => new Date(NOW.getTime() + (i + 1) * 12 * 3_600_000)
				}
			);
		}
		const stale = staleFeeds(db, urls, new Date(NOW.getTime() + 60 * 3_600_000)).map((f) => f.url);
		expect(stale.sort()).toEqual(urls);
		expect(
			staleFeeds(db, urls, new Date(NOW.getTime() + 24 * 3_600_000)).map((f) => f.url)
		).toEqual([urls[1]]);
	});

	it('honours Retry-After, capped at a day', () => {
		expect(backoffUntil(1, NOW, '120').getTime() - NOW.getTime()).toBe(120_000);
		expect(backoffUntil(1, NOW, '999999').getTime() - NOW.getTime()).toBe(DAY);
		expect(backoffUntil(1, NOW).getTime()).toBe(NOW.getTime());
		expect(backoffUntil(10, NOW).getTime() - NOW.getTime()).toBe(DAY);
	});
});
