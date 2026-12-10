// Hourly at :10: Jev judges new feed entries (worth showing? + tags), at most
// 150 a run, newest first (docs/feeds.md). Waits for a feed-refresh still running.
// Fails only when Jev answered none of a batch, so one bad entry can't keep it red.
import { feedsDb } from '#lib/server/feeds/db.ts';
import { judgeEntries } from '#lib/server/feeds/judge.ts';
import { withFeeds } from '#lib/server/feeds/lock.ts';
import { defineJob } from '#lib/server/scheduler.ts';
import { getConfig } from '#lib/server/config.ts';

defineJob(
	'feed-judge',
	'10 * * * *',
	() =>
		withFeeds(async () => {
			if (!getConfig().feeds?.length) return;
			const run = await judgeEntries(feedsDb());
			if (run.judged === 0 && run.failed === 0) return;
			if (run.judged === 0) throw new Error(`Jev answered none of ${run.failed} entries`);
			return `${run.judged} judged, ${run.failed} failed${run.gaveUp ? ` (${run.gaveUp} given up)` : ''}, ${run.left} waiting`;
		}),
	{ recordIdle: false, alertAfter: 3 }
);
