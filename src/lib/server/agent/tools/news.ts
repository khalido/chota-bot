/**
 * news agent-tool — what's new in the feeds chota follows (docs/feeds.md):
 * AI and tech blogs, Hacker News, Pakistan news, science, kids' science.
 * Wraps `#lib/server/feeds/read.ts > findNews`; best first by Jev's "worth
 * showing", then newest. Also searches the year-long archive ("what did
 * Karpathy write about goals"), and opens one entry's stored text for "tell
 * me more about the second one".
 */
import { tool } from 'ai';
import { FEED_TOPICS } from '#lib/config.ts';
import { z } from 'zod';
import { feedsDb } from '#lib/server/feeds/db.ts';
import { FULL_BODY_CHARS } from '#lib/server/feeds/digest.ts';
import { findNews, openEntry } from '#lib/server/feeds/read.ts';
import spec from '#lib/server/decisions/feed-pick.json';
import { sydneyDateShort } from '#lib/time.ts';

/** About 4K tokens: plenty to answer from, without filling the context. */
const OPEN_CHARS = 16_000;

export const newsTool = tool({
	description: `Recent posts and news from the feeds the family follows, best first, with links. Topics: ai (AI and software blogs: Simon Willison, Karpathy, Anthropic…), tech (Hacker News best), pakistan (Dawn and others), science (Quanta, NASA…), kids (kids' science). Use for "what's new in AI", "any Pakistan news today", "best of HN this week", "anything for the kids about space". Also searches up to a year back by words or a blog's name ("what has Karpathy written lately" → query "karpathy", days 365). Prefer this over web_search for news from these sources; use web_search for anything else. A digest is a short write-up already made for the reader (busy HN threads include what the comments think); prefer it over the summary. Give each item's link in your reply. For "tell me more" about one already mentioned, call this with open set to its link (or title): it returns the stored article text, so web_fetch isn't needed. Items with noRewrite must be quoted as given, with credit, never reworded. Tags you can filter on: ${Object.keys(spec.tags).join(', ')}.`,
	inputSchema: z.object({
		topic: z.enum(FEED_TOPICS).optional().describe('Leave out for every topic.'),
		query: z
			.string()
			.optional()
			.describe('Words to find in the post or the blog name, e.g. "karpathy", "agents".'),
		days: z.number().int().min(1).max(365).optional().describe('How far back; default 7.'),
		tag: z
			.enum(Object.keys(spec.tags) as [string, ...string[]])
			.optional()
			.describe('Only posts with this tag, e.g. "maths", "kid-friendly".'),
		open: z
			.string()
			.optional()
			.describe(
				'Read one stored entry: its link (best), its HN thread link, or words from its title. Other fields are ignored.'
			),
		limit: z.number().int().min(1).max(25).optional().describe('Default 10.')
	}),
	execute: async ({ open, ...q }) => {
		if (open) {
			const e = openEntry(feedsDb(), open);
			if (!e)
				return { note: 'not in the stored feeds; if you have its link, read it with web_fetch' };
			return {
				title: e.title,
				source: e.source,
				date: sydneyDateShort(e.published),
				link: e.link,
				...(e.discussion ? { discussion: e.discussion } : {}),
				...(e.digest ? { digest: e.digest } : {}),
				text: e.text.slice(0, OPEN_CHARS),
				...(e.text.length < FULL_BODY_CHARS
					? { note: 'this may be only a teaser; if it is not enough, web_fetch the link' }
					: e.truncated || e.text.length > OPEN_CHARS
						? { note: 'the text is cut here; the post goes on' }
						: {}),
				...(e.noRewrite
					? { noRewrite: 'Quote a short passage as written, with credit and the link; no summary.' }
					: {})
			};
		}
		const items = findNews(feedsDb(), q);
		if (items.length === 0) return { items: [], note: 'nothing in the feeds for that' };
		return {
			items: items.map((i) => ({
				title: i.title,
				source: i.source,
				date: sydneyDateShort(i.published),
				link: i.link,
				...(i.digest ? { digest: i.digest } : { summary: i.summary.slice(0, 300) }),
				...(i.tags.length ? { tags: i.tags } : {}),
				...(i.worth !== null ? { worth: Math.round(i.worth * 100) / 100 } : {}),
				...(i.discussion ? { discussion: i.discussion } : {}),
				...(i.noRewrite ? { noRewrite: true } : {})
			}))
		};
	}
});
