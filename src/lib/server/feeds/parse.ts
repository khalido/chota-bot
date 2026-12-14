/**
 * A feed's text as entry rows: no network, no database. RSS, Atom, RDF and
 * JSON Feed all come down to one `FeedItem` (after jaldi's `readFeed`,
 * ~/code/jaldi/jaldi-agent/src/feeds/feeds.ts), then a row with plain-text
 * summary and body, an image, a canonical link and a safe date.
 */
import * as cheerio from 'cheerio';
import { parseFeed } from 'feedsmith';
import type { NewFeedEntry } from './schema.ts';

/** Only the newest this many items of one fetch are read (the HF blog sends ~930). */
export const MAX_ITEMS = 50;
/** A description this long with no content is the full text (Simon Willison's feed sends posts that way). */
export const FULL_TEXT_CHARS = 1_000;
/** The short summary kept for every entry. */
export const SUMMARY_CHARS = 500;
/** A whole post fits; a runaway one is cut and marked. */
export const BODY_CHARS = 256_000;

export interface FeedItem {
	id: string;
	link?: string;
	title?: string;
	/** HTML or text, as the feed gave it. */
	description?: string;
	/** The full content, HTML, when the feed carries it. */
	content?: string;
	author?: string;
	published?: Date;
	image?: string;
}

const parseDate = (text: string | undefined): Date | undefined => {
	if (!text) return undefined;
	const ms = Date.parse(text);
	return Number.isNaN(ms) ? undefined : new Date(ms);
};

interface MediaLike {
	thumbnails?: { url?: string }[];
	contents?: { url?: string; medium?: string; type?: string }[];
	groups?: {
		thumbnails?: { url?: string }[];
		contents?: { url?: string; medium?: string; type?: string }[];
	}[];
}

/** The first picture in Media RSS: a thumbnail, else an image content. */
function mediaImage(media: MediaLike | undefined): string | undefined {
	if (!media) return undefined;
	const isImage = (c: { medium?: string; type?: string }) =>
		c.medium === 'image' || c.type?.startsWith('image/');
	for (const m of [media, ...(media.groups ?? [])]) {
		const url =
			m.thumbnails?.find((t) => t.url)?.url ?? m.contents?.find((c) => c.url && isImage(c))?.url;
		if (url) return url;
	}
	return undefined;
}

const enclosureImage = (enclosures: { url?: string; type?: string }[] | undefined) =>
	enclosures?.find((e) => e.url && e.type?.startsWith('image/'))?.url;

/** Hacker News, from its own search API or the hnrss.org mirror. */
export const isHnFeed = (url: string) => /\b(hn\.algolia\.com|hnrss\.org)\//.test(url);

/**
 * HN's search API (hn.algolia.com) as feed items. It can ask for stories over
 * a number of comments, which is what hnrss.org was for until its filtered
 * feeds stopped answering (10 Dec 2026).
 */
function readHnSearch(text: string): { title: string; items: FeedItem[] } {
	const { hits } = JSON.parse(text) as {
		hits: {
			objectID: string;
			title?: string;
			url?: string;
			author?: string;
			points?: number;
			num_comments?: number;
			created_at?: string;
			story_text?: string;
		}[];
	};
	return {
		title: 'Hacker News',
		items: hits.map((h) => {
			const thread = `https://news.ycombinator.com/item?id=${h.objectID}`;
			return {
				id: thread,
				link: h.url || thread,
				title: h.title,
				description: `${h.story_text ?? ''}<p>${h.points ?? 0} points, ${h.num_comments ?? 0} comments: ${thread}</p>`,
				author: h.author,
				published: parseDate(h.created_at)
			};
		})
	};
}

/** A feed's title and items, whichever format it is. Throws when it's none of them. */
export function readFeed(text: string): { title?: string; items: FeedItem[] } {
	if (/^\s*\{/.test(text) && text.includes('"hits"')) return readHnSearch(text);
	const parsed = parseFeed(text);
	const items: FeedItem[] = [];
	const push = (item: Omit<FeedItem, 'id'> & { id?: string }) => {
		const id = item.id?.trim() || item.link?.trim();
		if (id) items.push({ ...item, id });
	};
	switch (parsed.format) {
		case 'rss':
			for (const i of parsed.feed.items ?? []) {
				push({
					id: i.guid?.value,
					link: i.link,
					title: i.title,
					description: i.description,
					content: i.content?.encoded,
					author: i.authors?.[0]?.name ?? i.dc?.creators?.[0],
					published: parseDate(i.pubDate) ?? parseDate(i.dc?.dates?.[0]),
					image: mediaImage(i.media) ?? enclosureImage(i.enclosures)
				});
			}
			return { title: parsed.feed.title, items };
		case 'atom':
			for (const e of parsed.feed.entries ?? []) {
				const link =
					e.links?.find((l) => l.rel === undefined || l.rel === 'alternate')?.href ??
					e.links?.[0]?.href;
				const enclosure = e.links?.find(
					(l) => l.rel === 'enclosure' && l.type?.startsWith('image/')
				);
				push({
					id: e.id,
					link,
					title: e.title?.value,
					description: e.summary?.value,
					content: e.content?.value,
					author: e.authors?.[0]?.name,
					published: parseDate(e.published) ?? parseDate(e.updated),
					image: mediaImage(e.media) ?? enclosure?.href
				});
			}
			return { title: parsed.feed.title?.value, items };
		case 'rdf':
			for (const i of parsed.feed.items ?? []) {
				push({
					id: i.link,
					link: i.link,
					title: i.title,
					description: i.description,
					author: i.dc?.creators?.[0],
					published: parseDate(i.dc?.dates?.[0])
				});
			}
			return { title: parsed.feed.title, items };
		case 'json':
			for (const i of parsed.feed.items ?? []) {
				push({
					id: i.id,
					link: i.url,
					title: i.title,
					description: i.summary,
					content: i.content_html ?? i.content_text,
					author: i.authors?.[0]?.name,
					published: parseDate(i.date_published),
					image: i.image ?? i.banner_image
				});
			}
			return { title: parsed.feed.title, items };
	}
}

const BLOCKS =
	'p, div, br, li, h1, h2, h3, h4, h5, h6, blockquote, pre, tr, figure, section, article';

/**
 * HTML as readable plain text: scripts and styles dropped, a break kept
 * between blocks so words don't run together, whitespace tidied. Plain text
 * passes through.
 */
export function htmlToText(html: string): string {
	if (!/[<&]/.test(html)) return html.replace(/[ \t]+/g, ' ').trim();
	const $ = cheerio.load(html);
	$('script, style, noscript, iframe').remove();
	$(BLOCKS).each((_, el) => {
		$(el).append('\n');
	});
	return $.root()
		.text()
		.replace(/[ \t\u00a0]+/g, ' ')
		.replace(/ *\n */g, '\n')
		.replace(/\n{3,}/g, '\n\n')
		.trim();
}

/** The first `<img>` in some HTML: many feeds (Dawn) put the picture only there. */
export function firstImage(html: string | undefined): string | undefined {
	if (!html || !html.includes('<img')) return undefined;
	return cheerio.load(html)('img[src]').first().attr('src') || undefined;
}

const TRACKING = /^(utm_\w+|fbclid|gclid|mc_cid|mc_eid|ref|ref_src)$/i;

/**
 * A link as a matching key: https, no `www.`, no trailing slash, no tracking
 * parameters or fragment. The same story from two feeds matches.
 */
export function canonicalUrl(link: string): string | null {
	const url = URL.parse(link);
	if (!url || !/^https?:$/.test(url.protocol)) return null;
	for (const key of [...url.searchParams.keys()])
		if (TRACKING.test(key)) url.searchParams.delete(key);
	const host = url.hostname.toLowerCase().replace(/^www\./, '');
	const path = url.pathname.replace(/\/+$/, '');
	return `https://${host}${url.port ? `:${url.port}` : ''}${path}${url.search}`;
}

const HN_ITEM = /https?:\/\/news\.ycombinator\.com\/item\?id=(\d+)/;

/** The Hacker News thread a text links (hnrss puts it in the description). */
export function hnDiscussion(...texts: (string | undefined)[]): string | null {
	for (const text of texts) {
		const id = text?.match(HN_ITEM)?.[1];
		if (id) return `https://news.ycombinator.com/item?id=${id}`;
	}
	return null;
}

/** Text of at most `max` characters, cut at a word and marked with "…". */
export const cut = (text: string, max: number) =>
	text.length <= max ? text : `${text.slice(0, max - 1).replace(/\s+\S*$/, '')}…`;

/**
 * An item as a row. A relative link is resolved against the feed's URL; a
 * date in the future (a wrong timezone) is stored as now, so it can't sit at
 * the top of "what's new" for hours.
 */
export function itemToRow(
	item: FeedItem,
	feedId: number,
	feedUrl: string,
	seenAt: Date,
	fallbackAuthor?: string
): NewFeedEntry {
	const description = item.description ? htmlToText(item.description) : '';
	const fullDescription = !item.content && description.length >= FULL_TEXT_CHARS;
	const bodyText = item.content ? htmlToText(item.content) : fullDescription ? description : '';
	const link = item.link ? (URL.parse(item.link, feedUrl)?.href ?? null) : null;
	const published = item.published && item.published > seenAt ? seenAt : (item.published ?? null);
	const title = item.title ? htmlToText(item.title) : '';
	return {
		feedId,
		guid: item.id,
		link,
		canonicalUrl: link ? canonicalUrl(link) : null,
		title: title || cut(description || bodyText, 80) || '(untitled)',
		author: item.author?.trim() || fallbackAuthor || null,
		publishedAt: published,
		seenAt,
		summary: cut(description || bodyText, SUMMARY_CHARS),
		body: bodyText ? bodyText.slice(0, BODY_CHARS) : null,
		bodyTruncated: bodyText.length > BODY_CHARS,
		imageUrl: item.image ?? firstImage(item.content ?? item.description) ?? null,
		// Only HN's own entries: a blog post that credits HN isn't the thread.
		discussionUrl: isHnFeed(feedUrl) ? hnDiscussion(item.link, item.description) : null
	};
}

/**
 * The rows worth inserting from one fetch: none published before `cutoff`,
 * then the newest `MAX_ITEMS`. An undated item sorts as seen now and a
 * future date as now, so neither falls off nor takes a top slot unfairly.
 */
export function feedRows(
	text: string,
	feed: { id: number; url: string },
	seenAt: Date,
	cutoff: Date
): { title?: string; rows: NewFeedEntry[] } {
	const { title, items } = readFeed(text);
	const when = (item: FeedItem) =>
		Math.min(item.published?.getTime() ?? seenAt.getTime(), seenAt.getTime());
	const newest = items
		.map((item, i) => ({ item, i }))
		.filter(({ item }) => !item.published || item.published >= cutoff)
		.sort((a, b) => when(b.item) - when(a.item) || a.i - b.i)
		.slice(0, MAX_ITEMS)
		.map(({ item }) => item);
	return { title, rows: newest.map((item) => itemToRow(item, feed.id, feed.url, seenAt, title)) };
}
