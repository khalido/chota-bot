import { describe, expect, it, vi } from 'vitest';

const getContents = vi.fn();
vi.mock('$app/env/private', () => ({ EXA_API_KEY: 'test' }));
vi.mock('exa-js', () => ({
	default: class {
		getContents = getContents;
	}
}));
const { readPage } = await import('./exa.ts');

describe('readPage', () => {
	it("returns the page's title and text, with a timeout", async () => {
		getContents.mockResolvedValueOnce({ results: [{ title: 'A', text: ' Hello ' }] });
		expect(await readPage('https://a.com', 100)).toEqual({
			title: 'A',
			text: 'Hello',
			author: null,
			publishedDate: null
		});
		expect(getContents.mock.calls[0][1]).toMatchObject({
			text: { maxCharacters: 100 },
			timeout: expect.any(Number)
		});
	});

	it('gives empty text when Exa has none', async () => {
		getContents.mockResolvedValueOnce({
			results: [],
			statuses: [{ status: 'error', error: { httpStatusCode: 404, tag: 'CRAWL_NOT_FOUND' } }]
		});
		expect(await readPage('https://gone.com', 100)).toEqual({
			title: null,
			text: '',
			author: null,
			publishedDate: null
		});
	});

	it('throws when the site is only down for now, so the caller can retry', async () => {
		getContents.mockResolvedValueOnce({
			results: [],
			statuses: [{ status: 'error', error: { httpStatusCode: 503, tag: 'CRAWL_HTTP_503' } }]
		});
		await expect(readPage('https://down.com', 100)).rejects.toThrow(/CRAWL_HTTP_503/);
	});

	it('treats a short bot check as no text, but not an article that mentions one', async () => {
		getContents.mockResolvedValueOnce({
			results: [{ title: 'Just a moment...', text: 'Just a moment... Checking your browser' }]
		});
		expect((await readPage('https://walled.com', 100)).text).toBe('');
		const long = 'How CAPTCHA works. '.repeat(100);
		getContents.mockResolvedValueOnce({ results: [{ title: 'CAPTCHA', text: long }] });
		expect((await readPage('https://a.com', 5000)).text).toBe(long.trim());
	});
});
