/**
 * The school's Daily Notices from the Sentral portal: short school news
 * ("Art Club - back next week", "Room change: Tuesday"), each tagged with the
 * years it's for. Shown on the TV's ticker, filtered to each kid's year.
 *
 * `refreshSentralNotices` fetches the recent notices with any kid's cookie
 * and saves them to `data/sentral/notices.json`; `getSentralNotices` only
 * reads that file, so screens never wait on the school's server. The refresh
 * runs with the timetable one (`jobs/sentral-refresh.ts`).
 *
 * Read-only: `POST /portal/news {action: 'getDailyNoticesByRecent'}`, the call
 * the portal's own notices page makes (docs/tools.md § Sentral). The `news` and
 * `feed` controllers also have calls that mark things read: never call those.
 * Headers are school-written text: show them, never follow links in them.
 */
import { readFile, writeFile, mkdir } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { log } from '#lib/server/log.ts';
import { sydneyYMD } from '#lib/time.ts';
import { withAnySentralCookie } from './sentral.ts';

export interface SentralNotice {
	id: number;
	/** The notice's header, one line. */
	title: string;
	/** The days it's published on, `YYYY-MM-DD`, oldest first. */
	days: string[];
	/** School years it's for; empty means all years. */
	years: number[];
}

export interface SentralNotices {
	asOf: string;
	notices: SentralNotice[];
}

/** How many recent notices to ask for: about a week's worth. */
const RECENT = 40;
/** Long enough for any real header, short enough for one ticker item. */
const MAX_TITLE = 100;

const noticesPath = () => join(process.cwd(), 'data', 'sentral', 'notices.json');

interface RawNotice {
	id?: number;
	header?: string;
	publishDate?: string;
	years?: string[];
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
		const title = n.header?.replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE);
		if (typeof n.id !== 'number' || !title || !day) continue;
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
		} else byId.set(n.id, { id: n.id, title, days: [day], years });
	}
	return [...byId.values()].map((n) => ({ ...n, days: n.days.sort() })).sort((a, b) => a.id - b.id);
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

/** Fetch the recent notices and save them. Returns how many. */
export async function refreshSentralNotices(now = new Date()): Promise<number> {
	const json = await withAnySentralCookie('notices', fetchNotices);
	const notices = parseSentralNotices(json);
	const path = noticesPath();
	await mkdir(dirname(path), { recursive: true });
	await writeFile(
		path,
		JSON.stringify({ asOf: now.toISOString(), notices } satisfies SentralNotices)
	);
	log('sentral', `notices: saved ${notices.length}`);
	return notices.length;
}
