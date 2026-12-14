/**
 * The school's own calendar from the Sentral portal: excursions, camps,
 * assemblies, parent nights. School-wide, so `forKid` keeps only the events
 * whose title names that kid's year ("Year 9 Camp", "Yr 7 Swim Survive").
 * Events that name no year stay off the TV; the printed sheets let a decision
 * model pick from those too (`school-news.ts`).
 *
 * `refreshSentralCalendar` fetches the current term with any kid's session
 * cookie and saves it to `data/sentral/calendar.json`; `getSentralCalendar`
 * only reads that file, so screens never wait on the school's server. The
 * refresh runs with the timetable one (`jobs/sentral-refresh.ts`).
 *
 * Read-only GET, documented in docs/tools.md § Sentral. Titles are
 * school-written text: show them, never follow the notes or links.
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { htmlToText } from '#lib/server/feeds/parse.ts';
import { log } from '#lib/server/log.ts';
import { sydneyYMD, ymdAddDays } from '#lib/time.ts';
import { cleanHeadline } from './headline.ts';
import { getSchoolWeek } from './schoolterms.ts';
import { withAnySentralCookie } from './sentral.ts';

export interface SentralEvent {
	id: number;
	title: string;
	/** First and last day, `YYYY-MM-DD`; equal for a one-day event. */
	from: string;
	to: string;
	/** Sydney start time `HH:MM`, or undefined for an all-day event. */
	time?: string;
	/** The notes as plain text. They say who an event is really for; never shown. */
	text?: string;
}

export interface SentralCalendar {
	asOf: string;
	events: SentralEvent[];
}

const MAX_TEXT = 4_000;

const calendarPath = () => join(process.cwd(), 'data', 'sentral', 'calendar.json');

interface RawEvent {
	id?: number;
	title?: string;
	start_time_hour?: string;
	start_time_minute?: string;
	notes?: string | null;
}

/**
 * The portal's `events` map (date → that day's events) as one event per id,
 * with its first and last day. The map key is the day; the nested `date` is
 * the series' first day, so it isn't used.
 */
export function parseSentralCalendar(json: unknown): SentralEvent[] {
	const days = (json as { events?: Record<string, RawEvent[]> })?.events;
	if (!days || typeof days !== 'object') throw new Error('Sentral calendar: no events map');
	const byId = new Map<number, SentralEvent>();
	for (const [day, list] of Object.entries(days).sort(([a], [b]) => a.localeCompare(b))) {
		for (const e of list ?? []) {
			const title = cleanHeadline(e.title);
			if (typeof e.id !== 'number' || !title) {
				log('sentral', `calendar: ${e.id} has no readable id or title, left out`);
				continue;
			}
			const seen = byId.get(e.id);
			if (seen) {
				seen.to = day;
				continue;
			}
			const time =
				e.start_time_hour && e.start_time_minute
					? `${e.start_time_hour.padStart(2, '0')}:${e.start_time_minute.padStart(2, '0')}`
					: undefined;
			const text = htmlToText(e.notes ?? '').slice(0, MAX_TEXT);
			byId.set(e.id, {
				id: e.id,
				title,
				from: day,
				to: day,
				...(time ? { time } : {}),
				...(text ? { text } : {})
			});
		}
	}
	return [...byId.values()].sort((a, b) => a.from.localeCompare(b.from) || a.id - b.id);
}

/**
 * The school years a title names: "Year 9", "Yr7", "Years 7 and 8", "Year
 * 10-11". Empty when it names none. A later calendar year after it ("Year 7
 * 2027") is next year's intake, so it doesn't count as the current Year 7.
 */
export function yearsNamed(title: string, thisYear = Number(sydneyYMD().slice(0, 4))): number[] {
	const years: number[] = [];
	for (const m of title.matchAll(YEARS)) {
		if (m[3] && Number(m[3]) > thisYear) continue;
		let last = Number(m[1]);
		years.push(last);
		for (const [, joiner, n] of m[2].matchAll(MORE_YEARS)) {
			const y = Number(n);
			if (/^(?:-|–|to)$/i.test(joiner)) while (++last < y) years.push(last);
			years.push((last = y));
		}
	}
	return years.filter((y) => y >= 7 && y <= 12);
}

/** "Year 9", "Yrs 7, 8 and 9", "Y8", each with any calendar year after it. */
const YEARS =
	/\b(?:years?\s*|yrs?\s*|y)(\d{1,2})(?!\d)((?:\s*(?:-|–|to|&|and|,)\s*\d{1,2}(?!\d))*)(?:\s+(20\d\d))?/gi;
const MORE_YEARS = /(-|–|to|&|and|,)\s*(\d{1,2})/gi;

/** True when a title names any school year, even one `yearsNamed` leaves out ("Year 6", next year's Year 7). */
export function namesAnyYear(title: string): boolean {
	return title.search(YEARS) >= 0;
}

/** The words an event is about, without its school year, term or calendar year: "Year 9 Camp 2026" → camp. Other numbers stay: "Group 1" isn't "Group 2". */
const subject = (title: string) =>
	title
		.replace(YEARS, ' ')
		.toLowerCase()
		.replace(/\bterm\s*\d\b|\b20\d\d\b/g, ' ')
		.match(/[a-z]+|\d+/g) ?? [];

/**
 * Two entries for one thing on one day: "Year 9 Camp" and "Year 9 Camp 2026",
 * "ZOO TRIP TENTATIVE DATE" and "Zoo Trip Term 4". They match on the same words,
 * or on the first two or three; one shared word isn't enough ("Camp" and "Camp
 * Information Night"), and two different start times are two events.
 */
export function sameEvent(a: SentralEvent, b: SentralEvent): boolean {
	if (a.from !== b.from || (a.time && b.time && a.time !== b.time)) return false;
	const [x, y] = [subject(a.title), subject(b.title)];
	if (x.length && x.join(' ') === y.join(' ')) return true;
	const n = Math.min(x.length, y.length, 3);
	return n > 1 && x.slice(0, n).join(' ') === y.slice(0, n).join(' ');
}

/**
 * One kid's events between `from` and `from + days` (inclusive): the ones that
 * name their year. A banner and its detail ("Year 9 Camp", "Year 9 Camp 2026")
 * starting the same day collapse to the first.
 */
export function forKid(
	events: SentralEvent[],
	year: number,
	from: string,
	days: number
): SentralEvent[] {
	const until = ymdAddDays(from, days);
	const mine = events.filter(
		(e) =>
			e.to >= from &&
			e.from <= until &&
			yearsNamed(e.title, Number(e.from.slice(0, 4))).includes(year)
	);
	return mine.filter((e, i) => !mine.slice(0, i).some((o) => sameEvent(o, e)));
}

/** The saved calendar, or null before the first refresh. */
export async function getSentralCalendar(): Promise<SentralCalendar | null> {
	const text = await readFile(calendarPath(), 'utf8').catch(() => null);
	return text ? (JSON.parse(text) as SentralCalendar) : null;
}

async function fetchCalendar(
	baseUrl: string,
	cookie: string,
	year: string,
	term: number
): Promise<unknown | null> {
	const res = await fetch(`${baseUrl}/portal/calendar/getCalendar/${year}/${term}`, {
		headers: { cookie, accept: 'application/json' },
		redirect: 'manual',
		signal: AbortSignal.timeout(15_000)
	});
	// A dead cookie redirects to the login page, and a failed call can be a 200 HTML shell.
	if (res.status !== 200) return null;
	try {
		return JSON.parse(await res.text());
	} catch {
		return null;
	}
}

/**
 * Fetch this term's calendar and save it, with any kid's cookie (one school,
 * one calendar). Returns the event
 * count, or 0 outside term time (nothing fetched). An empty term is a fault:
 * it throws and the last save stays.
 */
export async function refreshSentralCalendar(now = new Date()): Promise<number> {
	const week = await getSchoolWeek(now);
	if (!week) return 0;
	const year = sydneyYMD(now).slice(0, 4);
	const json = await withAnySentralCookie('calendar', (baseUrl, cookie) =>
		fetchCalendar(baseUrl, cookie, year, week.term)
	);
	const events = parseSentralCalendar(json);
	if (!events.length) throw new Error('no events came back, kept the last save');
	const path = calendarPath();
	await mkdir(dirname(path), { recursive: true });
	await writeFile(
		path,
		JSON.stringify({ asOf: now.toISOString(), events } satisfies SentralCalendar)
	);
	log('sentral', `calendar: saved ${events.length} events for term ${week.term}`);
	return events.length;
}
