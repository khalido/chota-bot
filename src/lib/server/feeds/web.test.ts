import { afterEach, describe, expect, it, vi } from 'vitest';

const getContents = vi.fn();
vi.mock('#lib/server/exa.ts', () => ({ exa: () => ({ getContents }) }));
const { fetchArticle, hnThread } = await import('./web.ts');

const c = (id: number, text: string | null, children: unknown[] = []) => ({
	id,
	author: `u${id}`,
	text,
	children
});

/** Answer Algolia with `tree` and Firebase with `story`. */
function hn(tree: unknown, story: unknown) {
	vi.stubGlobal(
		'fetch',
		vi.fn(async (url: string) => Response.json(url.includes('algolia') ? tree : story))
	);
}

afterEach(() => vi.unstubAllGlobals());

describe('hnThread', () => {
	it("orders top comments by HN's ranking, keeps direct replies, drops deleted ones", async () => {
		hn(
			{
				id: 1,
				children: [
					c(10, 'old &amp; low'),
					c(11, 'top', [c(12, '<p>reply</p>', [c(13, 'deep')])]),
					c(14, null)
				]
			},
			{ title: 'T', url: 'https://a.com', score: 200, descendants: 95, kids: [11, 14, 10] }
		);
		expect(await hnThread('1')).toEqual({
			title: 'T',
			url: 'https://a.com',
			points: 200,
			comments: 95,
			text: '',
			thread: 'u11: top\n  u12: reply\nu10: old & low'
		});
	});

	it('stops at maxComments', async () => {
		hn({ id: 1, children: [c(10, 'a', [c(11, 'b')]), c(12, 'c')] }, { title: 'T', kids: [10, 12] });
		expect((await hnThread('1', 2)).thread).toBe('u10: a\n  u11: b');
	});

	it('reads an Ask HN post with no link', async () => {
		hn({ id: 1, children: [] }, { title: 'Ask HN', text: 'What <i>now</i>?' });
		expect(await hnThread('1')).toMatchObject({ url: null, text: 'What now?' });
	});

	it('throws when HN fails', async () => {
		vi.stubGlobal(
			'fetch',
			vi.fn(async () => new Response('', { status: 503 }))
		);
		await expect(hnThread('1')).rejects.toThrow('HTTP 503');
	});
});

describe('fetchArticle', () => {
	it("returns the page's text, or '' when Exa has none", async () => {
		getContents.mockResolvedValueOnce({ results: [{ text: ' Hello ' }] });
		expect(await fetchArticle('https://a.com')).toBe('Hello');
		getContents.mockResolvedValueOnce({ results: [], statuses: [{ status: 'error' }] });
		expect(await fetchArticle('https://gone.com')).toBe('');
	});

	it('treats a short bot check as no text, but not an article that mentions one', async () => {
		getContents.mockResolvedValueOnce({
			results: [{ text: 'Just a moment... Checking your browser' }]
		});
		expect(await fetchArticle('https://walled.com')).toBe('');
		const long = 'How CAPTCHA works. '.repeat(100);
		getContents.mockResolvedValueOnce({ results: [{ text: long }] });
		expect(await fetchArticle('https://a.com')).toBe(long.trim());
	});
});
