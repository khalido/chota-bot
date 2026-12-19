/**
 * The one Exa client (search and page contents), shared by the book lookup,
 * saved content and the feed digests. Key: EXA_API_KEY.
 */
import Exa from 'exa-js';
import { EXA_API_KEY } from '$app/env/private';

let client: Exa | undefined;

export function exa(): Exa {
	if (!EXA_API_KEY) throw new Error('Set EXA_API_KEY in .env');
	client ??= new Exa(EXA_API_KEY);
	return client;
}

/** A short "page" saying one of these is a bot check, not the page (kotools' list, 10 Dec). */
const WALL =
	/not a robot|are you a robot|verify you are (a )?human|checking your browser|just a moment|enable javascript and cookies|unusual traffic|press (&|and) hold|attention required|access denied|captcha|you have been blocked|security checkpoint/i;
const WALL_MAX_CHARS = 1_500;
/** Long enough for a live crawl; short enough that the feeds lock, which waits on the digest job, frees up. */
const TIMEOUT_MS = 30_000;

/**
 * A page's title and text, up to `maxChars`. Empty text when Exa has none
 * (blocked, gone, not a page) or got a bot check instead: that's the page, and
 * each caller decides what an empty page means. Throws when it may work later:
 * the site is down or busy (5xx, 429), or Exa fails or takes over 30 s (exa-js
 * sets no timeout of its own).
 */
export async function readPage(
	url: string,
	maxChars: number
): Promise<{
	title: string | null;
	text: string;
	author: string | null;
	publishedDate: string | null;
}> {
	const r = await exa().getContents([url], {
		text: { maxCharacters: maxChars },
		timeout: TIMEOUT_MS
	});
	const page = r.results[0];
	const text = page?.text?.trim() ?? '';
	const failed = r.statuses?.[0]?.error;
	const code = failed?.httpStatusCode ?? 0;
	if (!text && (code >= 500 || code === 429))
		throw new Error(`${url} is not answering: ${failed?.tag ?? code}`);
	const walled = text.length < WALL_MAX_CHARS && WALL.test(text);
	return {
		title: page?.title ?? null,
		text: walled ? '' : text,
		author: page?.author?.trim() || null,
		publishedDate: page?.publishedDate || null
	};
}
