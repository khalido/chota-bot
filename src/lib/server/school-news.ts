/**
 * School news for the printed sheets: the few school notices and calendar
 * events worth a line (docs/tools.md § Sentral).
 *
 * `judgeSchoolItems` runs after each Sentral refresh: Jev answers "worth a
 * line?" once per item and the probability is kept in
 * `data/sentral/verdicts.json`. `getSchoolNews` only reads saved files, so a
 * print never waits on the school or on Jev; `pickSchoolNews` holds the rules.
 *
 * Only an item's own title is ever printed. Its text goes to Jev with students
 * listed the school's way ("Firstname S.") taken out; a full name in a sentence
 * looks like any other words, so it isn't caught.
 */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import type { FamilyMember } from '#lib/config.ts';
import { log, logErr } from '#lib/server/log.ts';
import {
	sydneyDayOfWeek,
	sydneyNoon,
	sydneyTimeCompact,
	sydneyTimeOnDay,
	sydneyYMD,
	ymdAddDays,
	ymdNextWeekday
} from '#lib/time.ts';
import spec from './decisions/school-news.json';
import { decideBooleans, questionsHash, type Question } from './decide.ts';
import { parseEventPeople } from './people.ts';
import {
	getSentralCalendar,
	namesAnyYear,
	sameEvent,
	yearsNamed,
	type SentralEvent
} from './tools/sentral-calendar.ts';
import { getSentralNotices, type SentralNotice } from './tools/sentral-notices.ts';
import { kidYear } from './tools/sentral.ts';

/** How far ahead events are judged: well past the longest lead a sheet gives. */
const JUDGE_AHEAD_DAYS = 7;
/** How much of an item's text Jev sees. */
const TEXT_CHARS = 1_500;
/** Failures in a row that mean Jev is down: stop, the next refresh tries again. */
const OUTAGE_AFTER = 3;

const QUESTION = spec.question as Question & { type: 'boolean' };

export interface SchoolNewsItem {
	title: string;
	/** When it's on: "9:30am", "today", "Mon 8:50am"; empty for a notice. */
	when: string;
	/** An event's first day, `YYYY-MM-DD`; a notice has none. */
	date?: string;
}

/** What Jev said about an item; `hash` covers the item, question and model, so an edit to any asks again. */
interface Verdict {
	p: number;
	hash: string;
	model: string;
}
export type Verdicts = Record<string, Verdict>;

const verdictsPath = () => join(process.cwd(), 'data', 'sentral', 'verdicts.json');

async function getVerdicts(): Promise<Verdicts> {
	const text = await readFile(verdictsPath(), 'utf8').catch(() => null);
	try {
		return text ? (JSON.parse(text) as Verdicts) : {};
	} catch (err) {
		// A write cut short: the next refresh asks again and rewrites it.
		logErr('sentral', 'school news: verdicts.json is unreadable, starting again', err);
		return {};
	}
}

const noticeKey = (n: SentralNotice) => `notice:${n.id}`;
const eventKey = (e: SentralEvent) => `event:${e.id}`;

/** One or more capitalised names, then one or two initials, dots optional. In capitals, a dot or comma is needed ("ANA B."). */
const LISTED_STUDENT =
	/(?<!\p{L})(?:(?:\p{Lu}['’\p{L}-]*\p{Ll}\s+)+\p{Lu}(?:\.?\p{Lu})?\.?|(?:\p{Lu}[\p{Lu}'’-]+\s+)+\p{Lu}(?:\.(?:\p{Lu}\.?)?|(?=,)))(?![\p{L}'’])/gu;
/** "Room B" and "Period A" are places and times, not students. */
const NOT_A_NAME =
	/\b(?:room|block|hall|gate|court|period|week|day|group|team|section|plan)\s+\S+$/i;

/** Notices list students as "Firstname S.": other people's children, so kept from the model. */
export function withoutStudentNames(text: string): string {
	return text.replace(LISTED_STUDENT, (m) => (NOT_A_NAME.test(m) ? m : '[student]'));
}

/** The question's state for one item. */
function stateOf(kind: 'notice' | 'calendar event', title: string, text = '', years?: number[]) {
	return {
		kind,
		title: withoutStudentNames(title),
		text: withoutStudentNames(text).slice(0, TEXT_CHARS),
		...(years ? { years: years.length ? years : 'all' } : {})
	};
}

/**
 * Ask Jev about every current item it hasn't judged, and drop verdicts for
 * items that are gone. A failed item is left for the next refresh. Several
 * failures in a row throw, so a lasting outage reaches the job's alert; one
 * item Jev won't answer doesn't.
 */
export async function judgeSchoolItems({
	now = new Date(),
	decide = decideBooleans
}: { now?: Date; decide?: typeof decideBooleans } = {}): Promise<{
	judged: number;
	failed: number;
}> {
	const today = sydneyYMD(now);
	const until = ymdAddDays(today, JUDGE_AHEAD_DAYS);
	const notices = (await getSentralNotices())?.notices ?? [];
	const events = (await getSentralCalendar())?.events ?? [];
	const items = [
		...notices
			.filter((n) => n.sheet !== undefined && n.sheet >= today)
			.map((n) => ({ key: noticeKey(n), state: stateOf('notice', n.title, n.text, n.years) })),
		...events
			.filter((e) => e.from >= today && e.from <= until)
			.map((e) => ({ key: eventKey(e), state: stateOf('calendar event', e.title, e.text) }))
	];
	const old = await getVerdicts();
	const verdicts: Verdicts = {};
	let judged = 0;
	let failed = 0;
	let inARow = 0;
	let lastError: unknown;
	for (const { key, state } of items) {
		const hash = questionsHash({ state, question: QUESTION, model: spec.model });
		if (old[key]?.hash === hash) {
			verdicts[key] = old[key];
			continue;
		}
		if (inARow >= OUTAGE_AFTER) {
			failed++;
			continue;
		}
		try {
			const { probabilities, model } = await decide('school-news', spec.model, state, {
				worth: QUESTION
			});
			if (probabilities.worth === undefined) throw new Error('no answer to "worth"');
			verdicts[key] = { p: probabilities.worth, hash, model };
			judged++;
			inARow = 0;
		} catch (err) {
			logErr('sentral', `school news: judging ${key} failed`, err);
			lastError = err;
			failed++;
			inARow++;
		}
	}
	await mkdir(dirname(verdictsPath()), { recursive: true });
	await writeFile(verdictsPath(), JSON.stringify(verdicts));
	log('sentral', `school news: judged ${judged}, failed ${failed}, of ${items.length} current`);
	if (inARow >= OUTAGE_AFTER) throw new Error('Jev is not answering', { cause: lastError });
	return { judged, failed };
}

/** A school headline in normal case: shouting lowered, stray "?" from lost emoji and end dots dropped. */
export function calmTitle(title: string): string {
	const t = title.replace(/^[?\s]+|(?<=\s)[?\s]+$|\.+$/g, '').trim();
	const letters = t.replace(/[^A-Za-z]/g, '');
	const upper = letters.replace(/[^A-Z]/g, '').length;
	if (!letters || upper / letters.length < 0.5) return t;
	const lowered = t
		// No vowel means initials, like SSC.
		.replace(/[A-Z]{2,}/g, (w) => (/[AEIOUY]/.test(w) ? w.toLowerCase() : w))
		.replace(
			/\b(?:mon|tues|wednes|thurs|fri|satur|sun)day\b/g,
			(d) => d[0].toUpperCase() + d.slice(1)
		);
	return lowered.charAt(0).toUpperCase() + lowered.slice(1);
}

/**
 * One kid's school news for the sheet dated `day`, most pressing first:
 * notices naming the kid, events that day, events up to the next weekday, then
 * the other notices. The sheet cuts the list to what fits.
 *
 * - An event prints the weekday before and on the day. One naming the kid's
 *   year still prints when Jev hasn't judged it; anything else unjudged doesn't.
 * - A notice prints once, on its `sheet` day. One that says "today" and isn't
 *   running that day is over (`stillOn`), even when it names the kid. Otherwise
 *   one that names the kid prints whatever its score, and says so.
 */
export function pickSchoolNews(
	{
		notices,
		events,
		verdicts
	}: { notices: SentralNotice[]; events: SentralEvent[]; verdicts: Verdicts },
	{ kid, year, day }: { kid: string; year: number | undefined; day: string }
): SchoolNewsItem[] {
	const worth = (key: string, unjudged = false) => {
		const p = verdicts[key]?.p;
		return p === undefined ? unjudged : p >= spec.threshold;
	};
	const next = ymdNextWeekday(day);
	const on = events
		.filter((e) => e.from >= day && e.from <= next)
		.filter((e) => {
			const named = yearsNamed(e.title, Number(e.from.slice(0, 4)));
			const mine = year !== undefined && named.includes(year);
			return (mine || !namesAnyYear(e.title)) && worth(eventKey(e), mine);
		})
		// A timed entry before an all-day one, so the pair below keeps the time.
		.sort((a, b) => a.from.localeCompare(b.from) || (a.time ?? '99').localeCompare(b.time ?? '99'));
	const eventItems = on
		.filter((e, i) => !on.slice(0, i).some((o) => sameEvent(o, e)))
		.map((e) => ({ title: calmTitle(e.title), when: whenText(e, day), date: e.from }));

	// The kid's name only, not their aliases: an initial would match any notice.
	const me: FamilyMember[] = [{ name: kid, role: 'kid', aliases: [kid] }];
	const noticeItems = notices
		.filter((n) => n.sheet === day)
		.filter((n) => n.years.length === 0 || (year !== undefined && n.years.includes(year)))
		.filter((n) => stillOn(n, day))
		.map((n) => ({ n, named: parseEventPeople(`${n.title} ${n.text ?? ''}`, me).length > 0 }))
		.filter(({ n, named }) => named || worth(noticeKey(n)))
		.sort((a, b) => (verdicts[noticeKey(b.n)]?.p ?? 0) - (verdicts[noticeKey(a.n)]?.p ?? 0));
	const line = (n: SentralNotice, tag = '') => ({ title: noticeTitle(n, day) + tag, when: '' });
	return [
		...noticeItems.filter((x) => x.named).map((x) => line(x.n, ` (names ${kid})`)),
		...eventItems,
		...noticeItems.filter((x) => !x.named).map((x) => line(x.n))
	];
}

/** False for a notice about a day that has passed: "today" read after its last day, "tomorrow" two days on. */
function stillOn(n: SentralNotice, day: string): boolean {
	if (n.days.includes(day)) return true;
	const words = `${n.title} ${n.text ?? ''}`;
	// "Forms are available from today" is still true tomorrow.
	if (/(?<!\b(?:from|as of|starting)\s+)\b(?:today|tonight)\b/i.test(words)) return false;
	return !/\btomorrow\b/i.test(words) || ymdAddDays(n.days.at(-1)!, 1) === day;
}

/** The notice's title; "tomorrow" posted the day before the sheet reads "today". */
function noticeTitle(n: SentralNotice, day: string): string {
	const title = calmTitle(n.title);
	return n.days.includes(day) ? title : title.replace(/\btomorrow\b/gi, 'today');
}

/** "9:30am" or "today" on the day, "Mon 9:30am" or "Mon" before it. */
function whenText(e: SentralEvent, day: string): string {
	const time = e.time ? sydneyTimeCompact(sydneyTimeOnDay(e.time, sydneyNoon(e.from))) : '';
	if (e.from === day) return time || 'today';
	return [sydneyDayOfWeek(sydneyNoon(e.from)), time].filter(Boolean).join(' ');
}

/** Every kid's school news for the sheet dated `day`, from the saved files. */
export async function getSchoolNews(
	kids: string[],
	day: string
): Promise<{ kid: string; items: SchoolNewsItem[] }[]> {
	const [notices, calendar, verdicts] = await Promise.all([
		getSentralNotices(),
		getSentralCalendar(),
		getVerdicts()
	]);
	const saved = {
		notices: notices?.notices ?? [],
		events: calendar?.events ?? [],
		verdicts
	};
	return Promise.all(
		kids.map(async (kid) => ({
			kid,
			items: pickSchoolNews(saved, { kid, year: await kidYear(kid), day })
		}))
	);
}
