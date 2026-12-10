// Hourly: fetch the feeds in chota.config.ts > feeds into data/feeds.db, then
// take the text of entries past a year (docs/feeds.md). One failing feed backs
// off and is listed in one rolled-up alert once it's been down two days; the
// job itself fails only when every feed fails, so a flaky blog can't keep it red.
import { clearAlert, raiseAlert } from '#lib/server/alerts.ts';
import { getConfig } from '#lib/server/config.ts';
import { feedsDb } from '#lib/server/feeds/db.ts';
import { withFeeds } from '#lib/server/feeds/lock.ts';
import { feedStatus } from '#lib/server/feeds/read.ts';
import { expireOld, STALE_HOURS, staleFeeds, syncFeeds } from '#lib/server/feeds/sync.ts';
import { defineJob } from '#lib/server/scheduler.ts';

defineJob(
	'feed-refresh',
	'0 * * * *',
	() =>
		withFeeds(async () => {
			const feeds = getConfig().feeds ?? [];
			if (feeds.length === 0) return 'no feeds configured';
			const db = feedsDb();
			const run = await syncFeeds(db, feeds);
			const expired = expireOld(db);
			const urls = feeds.map((f) => f.url);
			const stale = staleFeeds(db, urls);
			if (stale.length) {
				const list = stale
					.map((f) => `${f.title ?? f.url}: ${f.lastError ?? 'failing'}`)
					.join('; ');
				await raiseAlert(
					'feeds:stale',
					`${stale.length} feed(s) down over ${STALE_HOURS}h — ${list}`
				);
			} else {
				await clearAlert('feeds:stale', { recovered: 'Feeds are all fetching again.' });
			}
			// Every feed failing, or backing off after failing, is a real outage: say so
			// rather than report ok while all of them wait out their backoff.
			if (feedStatus(db, urls).every((f) => f.failures > 0)) {
				throw new Error(
					`every feed is failing (${urls.length}); first: ${run.results.find((r) => r.error)?.error ?? 'backing off'}`
				);
			}
			return `${run.inserted} new from ${run.feeds} feeds (${run.unchanged} unchanged, ${run.failed} failed, ${run.waiting} backing off)${expired ? `, ${expired} expired` : ''}`;
		}),
	{ alertAfter: 2 }
);
