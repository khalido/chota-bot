// Hourly at :20: short write-ups of the newest feed entries, by recipe (docs/feeds.md § Digest).
// The first recipe that takes an entry writes its digest: busy HN threads, kids' science, AI posts.
// Recipes and prompts live here, so tuning one is an edit to this file. Waits for refresh and judge.
import { feedsDb } from '#lib/server/feeds/db.ts';
import {
	digestEntries,
	gatherArticle,
	gatherThread,
	type Candidate,
	type Recipe
} from '#lib/server/feeds/digest.ts';
import { withFeeds } from '#lib/server/feeds/lock.ts';
import { isHnFeed } from '#lib/server/feeds/parse.ts';
import { defineJob } from '#lib/server/scheduler.ts';
import { getConfig } from '#lib/server/config.ts';

const isHn = (c: Candidate) => isHnFeed(c.feedUrl);
// Thinking off (feeds/digest.ts): kept to length and plain where asked, 10 Dec trial.
const HAIKU = 'anthropic/claude-haiku-5.5';

const HN = `You summarise a Hacker News story for a busy software developer who follows AI and startups.
Exactly two sentences, each under 30 words:
1. What the article says or shows: concrete, with names and numbers.
2. What the HN thread thinks: the main view, or the strongest pushback or correction.
Plain words, no hype. Start with the subject itself, never "The article", "The thread" or "HN". No preamble.`;

const KIDS = `You write one short item for a family's kids' science sheet, read by kids aged 8 to 14 in Sydney.
Two or three short sentences, 50 words at most: the most interesting fact or idea, explained simply.
Make it fun through the fact itself; at most one light joke, and never a closing line like "Pretty cool!" or "How amazing is that?".
Nothing scary or gory, no politics. Use only what the source says; never add facts.
Start with the fact itself; never mention the article, the sheet or the readers. No preamble, no title.`;

const BRIEF = `You summarise a post for a busy software developer who follows AI.
Two sentences, 45 words at most: what it says, and the one idea or number worth remembering.
Keep the author's view as theirs ("argues", "found"). Plain words, no hype, no preamble.`;

/** Checked in order: the first that takes an entry writes its digest. */
const RECIPES: Recipe[] = [
	{
		name: 'hn',
		take: isHn,
		gather: gatherThread(80),
		prompt: HN,
		// Kept to two sentences and caught the thread's corrections, where Haiku ran long (10 Dec trial).
		model: 'deepseek/deepseek-v4.1-flash'
	},
	{
		name: 'kids',
		take: (c) =>
			(c.topic === 'science' || c.topic === 'kids') &&
			c.tags.includes('kid-friendly') &&
			(c.pickP ?? 0) >= 0.7,
		gather: gatherArticle,
		prompt: KIDS,
		model: HAIKU
	},
	{
		name: 'brief',
		take: (c) =>
			c.audience === 'ko' && (c.topic === 'ai' || c.topic === 'tech') && (c.pickP ?? 0) >= 0.6,
		gather: gatherArticle,
		prompt: BRIEF,
		model: HAIKU
	}
];

defineJob(
	'feed-digest',
	'20 * * * *',
	() =>
		withFeeds(async () => {
			if (!getConfig().feeds?.length) return;
			const run = await digestEntries(feedsDb(), RECIPES);
			if (run.made + run.skipped + run.failed === 0) return;
			const summary = `${run.made} made, ${run.skipped} skipped, ${run.failed} failed${run.gaveUp ? ` (${run.gaveUp} given up)` : ''}`;
			// A recipe that's down alerts even when the others worked; what they made is already
			// stored. One entry failing on its own doesn't: it's in the summary, and retried.
			if (run.down.length) throw new Error(`${run.down.join(', ')} down: ${summary}`);
			return summary;
		}),
	{ recordIdle: false, alertAfter: 3 }
);
