/**
 * The school's Daily Notices from the Sentral portal: short school news
 * ("Art Club - back next week", "Room change: Tuesday"), each tagged with the
 * years it's for. Shown on the TV's ticker, filtered to each kid's year; the
 * few worth a line also go on the printed sheets (`school-news.ts`).
 *
 * `refreshSentralNotices` fetches the recent notices with any kid's cookie
 * and saves them to `data/sentral/notices.json`; `getSentralNotices` only
 * reads that file, so screens never wait on the school's server. The refresh
 * runs with the timetable one (`jobs/sentral-refresh.ts`).
 *
 * Read-only: `POST /portal/news {action: 'getDailyNoticesByRecent'}`, the call
 * the portal's own notices page makes (docs/tools.md § Sentral). The `news` and
 * `feed` controllers also have calls that mark things read: never call those.
 * Notices are school-written text: show the header, never follow links. The
 * body can list students by name, so it stays in the saved file.
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { htmlToText } from '#lib/server/feeds/parse.ts';
import { log, logErr } from '#lib/server/log.ts';
import { sydneyHHMM, sydneyYMD, ymdAddDays, ymdNextWeekday } from '#lib/time.ts';
import { cleanHeadline } from './headline.ts';
import { getSchoolWeek } from './schoolterms.ts';
import { withAnySentralCookie } from './sentral.ts';

export interface SentralNotice {
	id: number;
	/** The notice's header, one line. */
	title: string;
	/** The days it's published on, `YYYY-MM-DD`, oldest first. */
	days: string[];
	/** School years it's for; empty means all years. */
	years: number[];
	/** The body as plain text; often empty. */
	text?: string;
	/** Who posted it. */
	sender?: string;
	/** Names of attached files, usually posters. */
	files?: string[];
	/** The first morning sheet that could carry it, `YYYY-MM-DD`: it prints on that one only. */
	sheet?: string;
}

export interface SentralNotices {
	asOf: string;
	notices: SentralNotice[];
}

/** How many recent notices to ask for: about a week's worth. */
const RECENT = 40;
const MAX_TEXT = 4_000;
/** When the morning sheets print (`jobs/morning-print.ts`): a notice first seen later waits for the next. */
const SHEET_TIME = '06:45';

const noticesPath = () => join(process.cwd(), 'data', 'sentral', 'notices.json');

interface RawNotice {
	id?: number;
	header?: string;
	publishDate?: string;
	years?: string[];
	body?: string | null;
	sender?: string | null;
	attachments?: { file_name?: string }[] | null;
}

/** `DD/MM/YYYY` → `YYYY-MM-DD`, or null when it isn't one. */
function ymd(dmy: string | undefined): string | null {
	const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(dmy?.trim() ?? '');
	return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

/**
 * The portal's notices (one entry per notice per day it runs) as one notice
 * per id with all its days. Years: "All Years" is all; anything else that
 * isn't a number is logged and the notice is left out, so a new tag shows up
 * in the log rather than on the wrong kid's ticker.
 */
export function parseSentralNotices(json: unknown): SentralNotice[] {
	const list = Array.isArray(json)
		? json
		: Object.values((json ?? {}) as Record<string, unknown>).find(Array.isArray);
	if (!Array.isArray(list)) throw new Error('Sentral notices: no list in the reply');
	const byId = new Map<number, SentralNotice>();
	for (const n of list as RawNotice[]) {
		const day = ymd(n.publishDate);
		const title = cleanHeadline(n.header);
		if (typeof n.id !== 'number' || !title || !day) {
			log('sentral', `notices: ${n.id} has no readable id, headline or date, left out`);
			continue;
		}
		const tags = (n.years ?? []).map((y) => y.trim());
		const all = tags.length === 0 || tags.some((y) => /^all years$/i.test(y));
		const years = all ? [] : tags.map(Number).filter((y) => Number.isInteger(y));
		if (!all && years.length !== tags.length) {
			log('sentral', `notices: unknown years ${JSON.stringify(tags)} on ${n.id}, left out`);
			continue;
		}
		const seen = byId.get(n.id);
		if (seen) {
			if (!seen.days.includes(day)) seen.days.push(day);
			continue;
		}
		const text = htmlToText(n.body ?? '').slice(0, MAX_TEXT);
		const sender = n.sender?.trim();
		const files = (n.attachments ?? []).flatMap((a) => a.file_name ?? []);
		byId.set(n.id, {
			id: n.id,
			title,
			days: [day],
			years,
			...(text ? { text } : {}),
			...(sender ? { sender } : {}),
			...(files.length ? { files } : {})
		});
	}
	return [...byId.values()].map((n) => ({ ...n, days: n.days.sort() })).sort((a, b) => a.id - b.id);
}

/**
 * Give each notice its `sheet`, kept from the last save once set. A notice new
 * to us goes on the next morning sheet still to print, or on its own first day
 * if that's later. One saved before `sheet` existed counts as seen on its
 * first day, so old notices aren't all new again.
 */
export function withSheets(
	notices: SentralNotice[],
	saved: SentralNotice[],
	now = new Date()
): SentralNotice[] {
	const before = new Map(saved.map((n) => [n.id, n]));
	const today = sydneyYMD(now);
	const yesterday = ymdAddDays(today, -1);
	const next = ymdNextWeekday(sydneyHHMM(now) < SHEET_TIME ? yesterday : today);
	return notices.map((n) => {
		const was = before.get(n.id);
		const sheet =
			was?.sheet ?? (was ? ymdNextWeekday(n.days[0]) : n.days[0] > next ? n.days[0] : next);
		return { ...n, sheet };
	});
}

/** One kid's notices published on `day`: all-years ones and their own year's, newest first. */
export function noticesForKid(
	notices: SentralNotice[],
	year: number | undefined,
	day = sydneyYMD()
): SentralNotice[] {
	return notices
		.filter(
			(n) =>
				n.days.includes(day) &&
				(n.years.length === 0 || (year !== undefined && n.years.includes(year)))
		)
		.sort((a, b) => b.id - a.id);
}

/** The saved notices, or null before the first refresh. */
export async function getSentralNotices(): Promise<SentralNotices | null> {
	const text = await readFile(noticesPath(), 'utf8').catch(() => null);
	return text ? (JSON.parse(text) as SentralNotices) : null;
}

async function fetchNotices(baseUrl: string, cookie: string): Promise<unknown | null> {
	const res = await fetch(`${baseUrl}/portal/news`, {
		method: 'POST',
		headers: { cookie, accept: 'application/json', 'content-type': 'application/json' },
		body: JSON.stringify({ action: 'getDailyNoticesByRecent', amount_of_notices: RECENT }),
		redirect: 'manual',
		signal: AbortSignal.timeout(15_000)
	});
	// A dead cookie redirects to the login page or gets a 403; a failed call can be a 200 HTML shell.
	if (res.status !== 200) return null;
	try {
		return JSON.parse(await res.text());
	} catch {
		return null;
	}
}

/**
 * Fetch the recent notices and save them. Returns how many. None at all keeps
 * the last save, or the old notices would count as new and print again when
 * they came back; in term time that's also a fault, so it throws.
 */
export async function refreshSentralNotices(now = new Date()): Promise<number> {
	const json = await withAnySentralCookie('notices', fetchNotices);
	const found = parseSentralNotices(json);
	if (!found.length) {
		if (await getSchoolWeek(now)) throw new Error('none came back, kept the last save');
		log('sentral', 'notices: none came back, kept the last save');
		return 0;
	}
	const saved = await getSentralNotices().catch((err) => {
		// A write cut short. Carry on and replace it; the week's notices count as new once.
		logErr('sentral', 'notices: the saved file is unreadable, replacing it', err);
		return null;
	});
	const notices = withSheets(found, saved?.notices ?? [], now);
	const path = noticesPath();
	await mkdir(dirname(path), { recursive: true });
	await writeFile(
		path,
		JSON.stringify({ asOf: now.toISOString(), notices } satisfies SentralNotices)
	);
	log('sentral', `notices: saved ${notices.length}`);
	return notices.length;
}
