/**
 * /admin/sentral — per-kid Sentral debug. Surfaces what's on disk + lets
 * you trigger a refresh without waiting for the cron.
 *
 * For each kid configured via SENTRAL_<NAME>_* env, returns the
 * .ics + cookie file state (exists / mtime / event count) so a quick
 * eyeball tells you whether `refreshTimetable` is needed. The page
 * itself has a button per kid that POSTs to /api/admin/sentral/refresh.
 */
import { stat, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { configuredSentralKids, getSchedule } from '#lib/server/tools/sentral.ts';
import { getSchoolNews } from '#lib/server/school-news.ts';
import { errorMessage, logErr } from '#lib/server/log.ts';
import { recentRuns } from '#lib/server/scheduler.ts';
import { sydneyTimeShort, sydneyYMD } from '#lib/time.ts';
import { parseIcsEvents } from '#lib/server/ics.ts';
import type { PageServerLoad } from './$types';

export interface SentralKidStatus {
	who: string;
	ics: { exists: boolean; mtime?: string; events?: number; todayPeriods?: number; bytes?: number };
	/** Today's lessons, in order. */
	periods: { time: string; subject: string; room?: string }[];
	/** What today's printed sheet carries from school. */
	news: { title: string; when: string }[];
	cookie: { exists: boolean; mtime?: string; bytes?: number };
}

async function fileInfo(path: string) {
	try {
		const s = await stat(path);
		return { exists: true, mtime: s.mtime.toISOString(), bytes: s.size };
	} catch {
		return { exists: false };
	}
}

export const load: PageServerLoad = async () => {
	const kids = configuredSentralKids();
	const dir = join(process.cwd(), 'data', 'sentral');
	// The same lookup the printed sheets use; a failure shows on the page, not as "no news".
	let newsError: string | null = null;
	const newsByKid = await getSchoolNews(kids, sydneyYMD()).catch((err) => {
		newsError = errorMessage(err);
		logErr('admin', 'school news for /admin/sentral failed', err);
		return [];
	});
	const status = await Promise.all(
		kids.map(async (who): Promise<SentralKidStatus> => {
			const icsPath = join(dir, `${who}-timetable.ics`);
			const cookiePath = join(dir, `${who}-cookie.txt`);
			const ics = await fileInfo(icsPath);
			const cookie = await fileInfo(cookiePath);
			let events: number | undefined;
			let periods: SentralKidStatus['periods'] = [];
			if (ics.exists) {
				const text = await readFile(icsPath, 'utf8').catch(() => '');
				events = parseIcsEvents(text).length;
				periods = (await getSchedule(who)).map((p) => ({
					time: sydneyTimeShort(p.start),
					subject: p.subject,
					room: p.room
				}));
			}
			const news = (newsByKid.find((n) => n.kid === who)?.items ?? []).map((i) => ({
				title: i.title,
				when: i.when
			}));
			return { who, ics: { ...ics, events, todayPeriods: periods.length }, cookie, periods, news };
		})
	);
	const [last] = recentRuns('sentral-refresh', 1);
	return { kids: status, lastRun: last ?? null, newsError, now: new Date() };
};
