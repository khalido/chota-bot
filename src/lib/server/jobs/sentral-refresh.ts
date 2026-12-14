// Re-download each configured kid's Sentral timetable .ics, and the school's
// calendar (tools/sentral-calendar.ts) and daily notices (tools/sentral-notices.ts), across the school day. Morning ticks (06:30/07:30/08:30) keep the print cache current before
// the 06:45 morning print, and catch same-day school changes. An evening tick
// at 17:30 picks up any school updates pushed during/after class so a kid (or
// parent) viewing the dashboard after-school sees the latest, AND a "print
// tomorrow's brief" tonight has fresh data.
//
// If a session cookie has expired, refreshTimetable self-heals via
// agent-browser (`refreshSentralCookie`); the failure mode is fully
// unreachable Sentral, which logs here and the print degrades to the last
// good .ics on disk.
import { defineJob } from '#lib/server/scheduler.ts';
import { configuredSentralKids, refreshTimetable } from '#lib/server/tools/sentral.ts';
import { refreshSentralCalendar } from '#lib/server/tools/sentral-calendar.ts';
import { judgeSchoolItems } from '#lib/server/school-news.ts';
import { refreshSentralNotices } from '#lib/server/tools/sentral-notices.ts';
import { errorMessage } from '#lib/server/log.ts';

defineJob(
	'sentral-refresh',
	'30 6,7,8,17 * * 1-5',
	async () => {
		const kids = configuredSentralKids();
		if (kids.length === 0) return 'no kids configured';
		// One kid at a time, with a short breather in between. The kids' session
		// cookies expire on the same weekly cadence (sentral-login, Mondays), so a
		// parallel run would fire concurrent SAML re-logins — serialized here, and
		// belt-and-braces via the withBrowser() mutex inside loginSentral. The gap
		// also keeps us a polite client of the school's Sentral instance.
		const results: string[] = [];
		const failed: string[] = [];
		for (const kid of kids) {
			if (results.length + failed.length > 0) await new Promise((r) => setTimeout(r, 3_000));
			try {
				const { events } = await refreshTimetable(kid);
				results.push(`${kid}: ${events} events`);
			} catch (err) {
				failed.push(`${kid}: ${errorMessage(err)}`);
			}
		}
		// Then the school calendar (one per school, so after the kids' cookies are fresh).
		try {
			results.push(`calendar: ${await refreshSentralCalendar()} events`);
		} catch (err) {
			failed.push(`calendar: ${errorMessage(err)}`);
		}
		// And the daily notices, for the TV ticker and the printed sheets.
		try {
			results.push(`notices: ${await refreshSentralNotices()}`);
		} catch (err) {
			failed.push(`notices: ${errorMessage(err)}`);
		}
		// Last, judge what's new for the printed sheets, so a slow model can't hold up the data.
		try {
			const { judged, failed: missed } = await judgeSchoolItems();
			results.push(`school news: ${judged} judged${missed ? `, ${missed} failed` : ''}`);
		} catch (err) {
			failed.push(`school news: ${errorMessage(err)}`);
		}
		// Every kid is tried; any failure fails the run. Alerts on the second miss in
		// a row — one flaky login is covered by the cached .ics.
		if (failed.length) throw new Error([...failed, ...results].join('; '));
		return results.join('; ');
	},
	{ alertAfter: 2 }
);
