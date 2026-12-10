/**
 * news agent-tool — what's new in the feeds chota follows (docs/feeds.md):
 * AI and tech blogs, Hacker News, Pakistan news, science, kids' science.
 * Wraps `#lib/server/feeds/read.ts > findNews`; best first by Jev's "worth
 * showing", then newest. Also searches the year-long archive ("what did
 * Karpathy write about goals").
 */
import { tool } from 'ai';
import { FEED_TOPICS } from '#lib/config.ts';
import { z } from 'zod';
import { feedsDb } from '#lib/server/feeds/db.ts';
import { findNews } from '#lib/server/feeds/read.ts';
import spec from '#lib/server/decisions/feed-pick.json';
import { sydneyDateShort } from '#lib/time.ts';

export const newsTool = tool({
	description: `Recent posts and news from the feeds the family follows, best first, with links. Topics: ai (AI and software blogs: Simon Willison, Karpathy, Anthropic…), tech (Hacker News best), pakistan (Dawn and others), science (Quanta, NASA…), kids (kids' science). Use for "what's new in AI", "any Pakistan news today", "best of HN this week", "anything for the kids about space". Also searches up to a year back by words or a blog's name ("what has Karpathy written lately" → query "karpathy", days 365). Prefer this over web_search for news from these sources; use web_search for anything else. A digest is a short write-up already made for the reader (busy HN threads include what the comments think); prefer it over the summary. Items with noRewrite must be quoted as given, with credit, never reworded. Tags you can filter on: ${Object.keys(spec.tags).join(', ')}.`,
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
		limit: z.number().int().min(1).max(25).optional().describe('Default 10.')
	}),
	execute: async (q) => {
		const items = findNews(feedsDb(), q);
		if (items.length === 0) return { items: [], note: 'nothing in the feeds for that' };
		return {
			items: items.map((i) => ({
				title: i.title,
				source: i.source,
				date: sydneyDateShort(i.published),
				link: i.link,
				// A no-rewrite item is quoted as sent, so it never carries a digest, even a merged copy's.
				...(i.digest && !i.noRewrite ? { digest: i.digest } : { summary: i.summary.slice(0, 300) }),
				...(i.tags.length ? { tags: i.tags } : {}),
				...(i.worth !== null ? { worth: Math.round(i.worth * 100) / 100 } : {}),
				...(i.discussion ? { discussion: i.discussion } : {}),
				...(i.noRewrite ? { noRewrite: true } : {})
			}))
		};
	}
});
