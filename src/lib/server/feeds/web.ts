/**
 * What the digest job reads beyond the feed (docs/feeds.md § Digest): a Hacker
 * News thread from HN's public APIs, and an article's text through Exa. Both
 * run hourly, so they live here rather than in kotools.
 */
import { exa } from '#lib/server/exa.ts';
import { htmlToText } from './parse.ts';

const ALGOLIA = 'https://hn.algolia.com/api/v1/items';
const FIREBASE = 'https://hacker-news.firebaseio.com/v0/item';
const TIMEOUT_MS = 20_000;
/** Enough of a page for the digest and the stored body. */
export const PAGE_CHARS = 50_000;
/** A short "page" saying one of these is a bot check, not the article (kotools' list, 10 Dec). */
const WALL =
	/not a robot|are you a robot|verify you are (a )?human|checking your browser|just a moment|enable javascript and cookies|unusual traffic|press (&|and) hold|attention required|access denied|captcha|you have been blocked|security checkpoint/i;
const WALL_MAX_CHARS = 1_500;

export interface HnThread {
	title: string;
	/** The linked article; null for an Ask HN. */
	url: string | null;
	points: number;
	comments: number;
	/** The post's own text (Ask HN), plain. */
	text: string;
	/** Top comments in HN's order with direct replies, indented. */
	thread: string;
}

interface AlgoliaItem {
	id: number;
	author: string | null;
	text: string | null;
	children?: AlgoliaItem[];
}

async function getJson<T>(url: string): Promise<T> {
	const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT_MS) });
	if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
	return (await res.json()) as T;
}

/**
 * One story and its top comments. Algolia gives the whole tree but oldest
 * first; Firebase's `kids` is HN's own ranking of the top-level comments.
 * Deleted and flagged comments come back without text and are left out.
 */
export async function hnThread(id: string, maxComments = 40): Promise<HnThread> {
	const [tree, story] = await Promise.all([
		getJson<AlgoliaItem>(`${ALGOLIA}/${id}`),
		getJson<{
			title?: string;
			url?: string;
			score?: number;
			descendants?: number;
			text?: string;
			kids?: number[];
		} | null>(`${FIREBASE}/${id}.json`)
	]);
	if (!story?.title) throw new Error(`HN ${id}: no story`);
	const rank = new Map((story.kids ?? []).map((k, i) => [k, i]));
	const top = [...(tree.children ?? [])].sort(
		(a, b) => (rank.get(a.id) ?? Infinity) - (rank.get(b.id) ?? Infinity)
	);
	const lines: string[] = [];
	const add = (c: AlgoliaItem, depth: number) => {
		if (c.text && lines.length < maxComments)
			lines.push(`${'  '.repeat(depth)}${c.author ?? '[deleted]'}: ${htmlToText(c.text)}`);
	};
	for (const c of top) {
		if (lines.length >= maxComments) break;
		if (!c.text) continue;
		add(c, 0);
		for (const r of c.children ?? []) add(r, 1);
	}
	return {
		title: story.title,
		url: story.url || null,
		points: story.score ?? 0,
		comments: story.descendants ?? 0,
		text: story.text ? htmlToText(story.text) : '',
		thread: lines.join('\n')
	};
}

/**
 * An article as clean text. An empty string when Exa has no text for the page
 * (blocked, gone, not a page) or got a bot check instead: that's the page, so
 * the caller skips it. Throws when Exa itself fails, so the caller can retry.
 */
export async function fetchArticle(url: string): Promise<string> {
	// Bounded: the feeds lock waits on this, and exa-js sets no timeout of its own.
	const r = await exa().getContents([url], {
		text: { maxCharacters: PAGE_CHARS },
		timeout: TIMEOUT_MS
	});
	const text = r.results[0]?.text?.trim() ?? '';
	return text.length < WALL_MAX_CHARS && WALL.test(text) ? '' : text;
}
