/**
 * What the digest job reads beyond the feed (docs/feeds.md § Digest): a Hacker
 * News thread from HN's public APIs, and an article's text through Exa. Both
 * run hourly, so they live here rather than in kotools.
 */
import { readPage } from '#lib/server/exa.ts';
import { fetchJson } from '#lib/server/tools/http.ts';
import { htmlToText } from './parse.ts';

const ALGOLIA = 'https://hn.algolia.com/api/v1/items';
const FIREBASE = 'https://hacker-news.firebaseio.com/v0/item';
const HN_TIMEOUT_MS = 20_000;
/** Replies kept per top comment, so one long argument can't fill the thread. */
const MAX_REPLIES = 3;
/** Enough of a page for the digest and the stored body. */
export const PAGE_CHARS = 50_000;

export interface HnThread {
	title: string;
	/** The linked article; null for an Ask HN. */
	url: string | null;
	points: number;
	comments: number;
	/** The post's own text (Ask HN), plain. */
	text: string;
	/** Top comments in HN's order, each with its first few direct replies, indented. */
	thread: string;
}

interface AlgoliaItem {
	id: number;
	author: string | null;
	text: string | null;
	children?: AlgoliaItem[];
}

/**
 * One story and its top comments. Algolia gives the whole tree but oldest
 * first; Firebase's `kids` is HN's own ranking of the top-level comments.
 * Deleted and flagged comments come back without text and are left out.
 */
export async function hnThread(id: string, maxComments = 40): Promise<HnThread> {
	const [tree, story] = await Promise.all([
		fetchJson<AlgoliaItem>(`${ALGOLIA}/${id}`, { label: 'HN Algolia', timeoutMs: HN_TIMEOUT_MS }),
		fetchJson<{
			title?: string;
			url?: string;
			score?: number;
			descendants?: number;
			text?: string;
			kids?: number[];
		} | null>(`${FIREBASE}/${id}.json`, { label: 'HN', timeoutMs: HN_TIMEOUT_MS })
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
		for (const r of (c.children ?? []).filter((r) => r.text).slice(0, MAX_REPLIES)) add(r, 1);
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
 * An article as clean text; empty when the page can't be read, so the caller
 * skips it. Throws when Exa itself fails, so the caller can retry.
 */
export async function fetchArticle(url: string): Promise<string> {
	return (await readPage(url, PAGE_CHARS)).text;
}
