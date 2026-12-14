/**
 * The screens chota shows on a TV through the Cast receiver (cast/, app
 * FCE23D20): Today, Week and Home, built from the same tools the dashboard
 * reads. `gatherTv` reads; `buildScreens` shapes, with no I/O, so tests feed
 * it fixed data. Times go out as instants; the receiver counts buses down and
 * drops past hours by itself, so a screen stays right between sends.
 *
 * From 18:00 the Today screen looks ahead (KO, 17 Nov): the calendar, chores,
 * school line and weather note are tomorrow's, as on the evening print.
 *
 * Mornings lead with a column per kid (KO picked it, 18 Nov): their school
 * hours and nudge, school dates coming up, their events and chores, under a
 * strip of clock, the bus, weather with what to wear, and the quote.
 *
 * The morning counts down to when to leave (the bus less the trip's walk, when
 * one is configured), says when that bus is late, and gives each kid their own
 * leave time. A kids' puzzle runs along the bottom; its answer shows a minute
 * before the first planned leave. A cancelled or late bus goes up as a banner.
 */
import { createHash } from 'node:crypto';
import type { Banner, Screen } from '../../../../cast/src/protocol/schema.ts';
import type { Ventilation } from '@khalido/home';
import { collectTripReports, pickPrintNotes, type TripReport } from '#lib/server/print/brief.ts';
import { pickPuzzle, type Puzzle } from '#lib/server/puzzles.ts';
import {
	getWeather,
	tomorrowSummary,
	weatherSummary,
	weatherWear,
	type Weather
} from '#lib/server/tools/weather.ts';
import { getCalendar, type CalendarEvent } from '#lib/server/tools/calendar.ts';
import { getChores, type ChoreAssignment } from '#lib/server/chores.ts';
import { getQuote, type Quote } from '#lib/server/tools/quotes.ts';
import { getSchedule, kidYear, type SchedulePeriod } from '#lib/server/tools/sentral.ts';
import { getSchoolWeek } from '#lib/server/tools/schoolterms.ts';
import {
	forKid,
	getSentralCalendar,
	type SentralEvent
} from '#lib/server/tools/sentral-calendar.ts';
import {
	getSentralNotices,
	noticesForKid,
	type SentralNotice
} from '#lib/server/tools/sentral-notices.ts';
import { sportsNudge } from '#lib/server/print/school-section.ts';
import { rainSummaryToday } from '#lib/server/print/weather-block.ts';
import { getConfig } from '#lib/server/config.ts';
import { houseNow } from '#lib/server/home.ts';
import { parseEventPeople } from '#lib/server/people.ts';
import type { FamilyMember } from '#lib/config.ts';
import { logErr } from '#lib/server/log.ts';
import {
	sydneyDateMedium,
	sydneyHour,
	sydneyNoon,
	sydneyTimeCompact,
	sydneyTimeOnDay,
	sydneyTimeRange,
	sydneyYMD,
	sydneyYMDOffset,
	ymdAddDays,
	ymdDiffDays
} from '#lib/time.ts';

export type { Screen };

/** From this Sydney hour the Today screen shows tomorrow. */
export const EVENING_HOUR = 18;
/** The school line stays on Today until this hour (then it's back at 18:00, for tomorrow). */
const SCHOOL_UNTIL_HOUR = 15;
/** How far ahead school events show: three weeks, so a camp or swim week is on the board well before. */
export const SCHOOL_EVENT_DAYS = 21;

/** `/tv` hands TvData to any browser in the house, and the school's full texts name students: titles only. */
type TvNotice = Pick<SentralNotice, 'id' | 'title'>;
type TvSchoolEvent = Omit<SentralEvent, 'text'>;

export interface TvData {
	/** True from 18:00: Today shows tomorrow. */
	evening: boolean;
	/** The day Today is about, YYYY-MM-DD (Sydney): today, or tomorrow in the evening. */
	day: string;
	trips: TripReport[];
	weather: Weather | null;
	/** The weather note: today's headline, or tomorrow's in the evening. */
	headline: string | null;
	/** What to wear or take today ("Umbrella and a jumper"); null in the evening or when nothing's needed. */
	wear: string | null;
	/** Today's rain in words, as on the print ("Rain 2-4pm"), or "No rain today"; null in the evening. */
	rain: { text: string; wet: boolean } | null;
	/** The kids, in config order: one morning column each. */
	kids: string[];
	/** The next seven days, from now. */
	events: CalendarEvent[];
	chores: ChoreAssignment[];
	/** Each kid's periods on `day`; empty on a weekend, a holiday, or mid-afternoon. */
	school: { kid: string; periods: SchedulePeriod[] }[];
	/** Each kid's school-calendar events from `day` to `SCHOOL_EVENT_DAYS` ahead (the ones naming their year). */
	schoolEvents: { kid: string; events: TvSchoolEvent[] }[];
	/** Each kid's Daily Notices from the school for `day` (all-years and their year's), newest first; none in the evening. */
	schoolNotices: { kid: string; notices: TvNotice[] }[];
	schoolWeek: { term: number; week: number } | null;
	/** For who each event is for, read from its title. */
	family: FamilyMember[];
	/** The day's TV-show quote: short ones suit the board's bottom row (the print's pool also has long comic strips). */
	quote: Quote | null;
	home: { summary: string; windows: Ventilation } | null;
	/** The weekday's notes from `chota.config.ts > printNotes` (Cousin day), as on the kids' morning print; none in the evening. */
	notes: { title: string; headline?: string; line: string }[];
	/** The day's puzzle, the same one as the printed brief's; null in the evening. */
	puzzle: Puzzle | null;
}

/** Everything the TV screens show. A source that fails is left empty, never fatal. */
export async function gatherTv(now = new Date()): Promise<TvData> {
	const config = getConfig();
	const hour = sydneyHour(now);
	const evening = hour >= EVENING_HOUR;
	// The same pivot as the evening print (brief.ts): noon tomorrow, Sydney.
	const ref = evening ? sydneyNoon(sydneyYMDOffset(1, now)) : now;
	const day = sydneyYMD(ref);
	const showSchool = evening || hour < SCHOOL_UNTIL_HOUR;
	const [trips, weather, events, school, schoolWeek, schoolEvents, schoolNotices] =
		await Promise.all([
			collectTripReports(now),
			getWeather().catch((err) => {
				logErr('tv', 'weather lookup failed:', err);
				return null;
			}),
			getCalendar({ range: 'week' }).catch((err) => {
				logErr('tv', 'calendar lookup failed:', err);
				return [] as CalendarEvent[];
			}),
			showSchool
				? Promise.all(
						config.kids.map(async (k) => ({
							kid: k.name,
							periods: await getSchedule(k.name, day).catch((err) => {
								logErr('tv', `timetable read failed for ${k.name}:`, err);
								return [];
							})
						}))
					)
				: [],
			getSchoolWeek(ref).catch((err) => {
				logErr('tv', 'school week lookup failed:', err);
				return null;
			}),
			schoolEventsFor(
				config.kids.map((k) => k.name),
				day
			).catch((err) => {
				logErr('tv', 'school calendar read failed:', err);
				return [];
			}),
			evening
				? []
				: schoolNoticesFor(
						config.kids.map((k) => k.name),
						day
					).catch((err) => {
						logErr('tv', 'school notices read failed:', err);
						return [];
					})
		]);
	const thresholds = config.home?.weather;
	return {
		evening,
		day,
		trips,
		weather,
		headline: !weather
			? null
			: evening
				? tomorrowSummary(weather, thresholds, now)
				: weatherSummary(weather, thresholds, now),
		wear: weather && !evening ? weatherWear(weather, thresholds, now) : null,
		rain: weather && !evening ? rainToday(weather, thresholds, now) : null,
		kids: config.kids.map((k) => k.name),
		events,
		chores: getChores({ now: ref }),
		school: school.filter((s) => s.periods.length > 0),
		schoolEvents,
		schoolNotices,
		schoolWeek,
		family: config.family ?? [],
		quote: getQuote({ date: now, kind: 'tv' }),
		home: houseNow(now.getTime()),
		notes: evening ? [] : pickPrintNotes(config.printNotes ?? [], ref),
		puzzle: evening ? null : dailyPuzzle(now)
	};
}

/** Today's 7am–7pm rain from the print's summary, capitalised for the screen; "No rain today" when dry. */
function rainToday(
	w: Weather,
	thresholds: Parameters<typeof rainSummaryToday>[2],
	now: Date
): TvData['rain'] {
	const r = rainSummaryToday(w.hourly, now, thresholds);
	return r ? { text: capitalise(r.text), wet: true } : { text: 'No rain today', wet: false };
}

/** The brief's puzzle for the day, or null when the curios file can't be read. */
function dailyPuzzle(now: Date): Puzzle | null {
	try {
		return pickPuzzle(now);
	} catch (err) {
		logErr('tv', 'puzzle unavailable:', err);
		return null;
	}
}

/** Each kid's Daily Notices for `day` from the saved file; a kid whose year isn't known gets the all-years ones. */
async function schoolNoticesFor(kids: string[], day: string): Promise<TvData['schoolNotices']> {
	const saved = await getSentralNotices();
	if (!saved) return [];
	return Promise.all(
		kids.map(async (kid) => ({
			kid,
			notices: noticesForKid(saved.notices, await kidYear(kid), day).map(({ id, title }) => ({
				id,
				title
			}))
		}))
	);
}

/** Each kid's events from the saved school calendar; a kid whose year isn't known gets none. */
async function schoolEventsFor(kids: string[], day: string): Promise<TvData['schoolEvents']> {
	const cal = await getSentralCalendar();
	if (!cal) return [];
	const out = await Promise.all(
		kids.map(async (kid) => {
			const year = await kidYear(kid);
			const events = year ? forKid(cal.events, year, day, SCHOOL_EVENT_DAYS) : [];
			return { kid, events: events.map(({ text: _, ...e }) => e) };
		})
	);
	return out.filter((k) => k.events.length > 0);
}

const HOURS = 4;
/** What the hero calendar fits on the TV (the receiver cuts the rest). */
const TIMED_EVENTS = 6;
/** "Upcoming", kept simple (KO): the next two per route. */
const BUSES_PER_ROUTE = 2;
const WEEK_DAYS = 7;

type Block = NonNullable<Screen['blocks']>[number];
type CalendarEventOut = Extract<Block, { type: 'calendar-day' }>['events'][number];

/** The receiver's cap on an id; a recurring Google event's id runs well past it. */
const MAX_ID = 100;

/** The event's id, or a short stable hash of it when it's too long for the receiver. */
export function eventId(id: string): string {
	return id.length <= MAX_ID ? id : createHash('sha1').update(id).digest('hex');
}

function eventOut(e: CalendarEvent, family: FamilyMember[]): CalendarEventOut {
	const who = parseEventPeople(e.summary, family);
	return {
		id: eventId(e.id),
		title: e.summary,
		...(e.isAllDay ? {} : { start: e.start.toISOString(), end: e.end.toISOString() }),
		...(e.location ? { where: e.location } : {}),
		...(who.length ? { who: who.join(', ') } : {})
	};
}

/** One bus row per route on each kid trip, with departures still to come. */
function busBlock(trips: TripReport[], now: Date): Block | null {
	const routes = trips.flatMap(({ trip, kids, departures }) => {
		const ahead = departures.filter((d) => d.estimatedAt.getTime() >= now.getTime());
		const byRoute = Map.groupBy(ahead, (d) => d.route);
		return [...byRoute].map(([route, ds]) => ({
			route,
			to: kids.length ? `${trip.label} · ${kids.join(', ')}` : trip.label,
			departures: ds.slice(0, BUSES_PER_ROUTE).map((d) => ({
				at: d.estimatedAt.toISOString(),
				realtime: d.realtime,
				...(d.cancelled ? { cancelled: true } : {})
			}))
		}));
	});
	return routes.length ? { type: 'bus', title: 'Buses', routes } : null;
}

function weatherBlock(
	w: Weather | null,
	headline: string | null,
	now: Date,
	more: { wear?: string | null; rain?: TvData['rain']; trace?: boolean } = {}
): Block | null {
	if (!w) return null;
	const today = w.hourly.filter((h) => sydneyYMD(h.at) === sydneyYMD(now));
	return {
		type: 'weather',
		now: {
			tempC: Math.round(w.tempC),
			condition: w.condition,
			feelsLikeC: Math.round(w.feelsLikeC),
			...(headline ? { note: headline } : {}),
			...(more.wear ? { wear: more.wear } : {}),
			...(more.rain ? { rain: more.rain } : {})
		},
		...(more.trace && today.length > 1
			? { trace: today.map((h) => ({ at: h.at.toISOString(), tempC: Math.round(h.tempC) })) }
			: {}),
		hours: w.hourly
			.filter((h) => h.at.getTime() > now.getTime())
			.slice(0, HOURS)
			.map((h) => ({ at: h.at.toISOString(), tempC: Math.round(h.tempC), rainPct: h.rainPct }))
	};
}

/** "Today" (or "Tomorrow" on the evening board), "Now, to Fri, 11 Dec", or the first day and how many days it runs. */
function whenText(e: TvSchoolEvent, d: Pick<TvData, 'day' | 'evening'>): string {
	const short = (ymd: string) => sydneyDateMedium(sydneyNoon(ymd));
	if (e.from <= d.day)
		return e.to > d.day ? `Now, to ${short(e.to)}` : d.evening ? 'Tomorrow' : 'Today';
	const days = ymdDiffDays(e.from, e.to) + 1;
	return `${short(e.from)}${days > 1 ? ` (${days} days)` : ''}`;
}

/**
 * Per kid: the day's hours and sports nudge, then what's coming up at school
 * ("Wed, 9 Dec (3 days) · Year 9 Camp"). Shown when either is there.
 */
function schoolBlock(d: TvData): Block | null {
	const kids = [...new Set([...d.school.map((s) => s.kid), ...d.schoolEvents.map((s) => s.kid)])];
	if (!kids.length) return null;
	const week = d.schoolWeek ? ` · T${d.schoolWeek.term} Wk${d.schoolWeek.week}` : '';
	const items = kids.flatMap((kid) => {
		const periods = d.school.find((s) => s.kid === kid)?.periods ?? [];
		const events = d.schoolEvents.find((s) => s.kid === kid)?.events ?? [];
		const rows: { id: string; text: string; meta: string }[] = [];
		if (periods.length) {
			const hours = sydneyTimeRange(periods[0].start, periods.at(-1)!.end);
			const nudge = sportsNudge(periods);
			rows.push({ id: `school:${kid}`, text: nudge ? `${hours} · ${nudge}` : hours, meta: kid });
		}
		for (const e of events)
			rows.push({
				id: `school-event:${e.id}:${kid}`,
				text: `${whenText(e, d)} · ${e.title}`,
				meta: kid
			});
		return rows;
	});
	return { type: 'list', title: `School${week}`, items };
}

/**
 * The day's events for the hero: all-day ones, then at most `TIMED_EVENTS`
 * timed ones. On a busy day the finished ones go first, so what's left of the
 * day stays on screen.
 */
export function dayEvents(d: Pick<TvData, 'events' | 'day'>, now: Date): CalendarEvent[] {
	const day = d.events.filter((e) => sydneyYMD(e.start) === d.day);
	const timed = day.filter((e) => !e.isAllDay);
	const ended = timed.filter((e) => e.end.getTime() <= now.getTime()).length;
	const drop = Math.min(ended, Math.max(0, timed.length - TIMED_EVENTS));
	return [...day.filter((e) => e.isAllDay), ...timed.slice(drop, drop + TIMED_EVENTS)];
}

/** “The quote.” — Speaker, *Title*; a comic exchange carries its speakers inline. */
export function quoteText(q: Quote): string {
	const by = [q.speaker, q.title ? `*${q.title}*` : ''].filter(Boolean).join(', ');
	return `“${q.quote}”${by ? `\n\n— ${by}` : ''}`;
}

/**
 * The daily briefing (KO, 17 Nov): the day's events and their times first and
 * biggest, the clock beside them; along the bottom weather, buses, chores, and
 * school on school mornings or else the day's quote. In the evening it's tomorrow's.
 */
function today(d: TvData, now: Date): Screen {
	const blocks: (Block | null)[] = [
		{
			type: 'calendar-day',
			title: d.evening ? 'Tomorrow' : 'Today',
			span: 3,
			events: dayEvents(d, now).map((e) => eventOut(e, d.family))
		},
		{ type: 'clock' },
		weatherBlock(d.weather, d.headline, now),
		busBlock(d.trips, now),
		d.chores.length
			? {
					type: 'list',
					title: 'Chores',
					items: d.chores.map((c) => ({
						id: `chore:${c.person}`,
						text: c.chores.join(', '),
						meta: c.person
					}))
				}
			: null,
		// One cell for both: school on school mornings, else the day's quote.
		schoolBlock(d) ?? (d.quote ? { type: 'text', title: 'Quote', text: quoteText(d.quote) } : null)
	];
	return {
		id: 'today',
		title: 'Today',
		columns: 4,
		// The hero row half as tall again as the second (the receiver's tested layout).
		rows: [3, 2],
		blocks: blocks.filter((b) => b !== null)
	};
}

/** The next seven days in columns, empty days included (the receiver's `week` block). */
function week(d: TvData, now: Date): Screen {
	const byDay = Map.groupBy(d.events, (e) => sydneyYMD(e.start));
	const todayKey = sydneyYMD(now);
	const days = Array.from({ length: WEEK_DAYS }, (_, i) => {
		const date = ymdAddDays(todayKey, i);
		return { date, events: (byDay.get(date) ?? []).map((e) => eventOut(e, d.family)) };
	});
	return { id: 'week', title: 'Week', columns: 1, blocks: [{ type: 'week', days }] };
}

const WINDOWS: Record<Ventilation['advice'], string> = {
	open: 'Open',
	close: 'Shut',
	either: 'Either',
	unknown: '—'
};

function house(d: TvData): Screen | null {
	if (!d.home) return null;
	const w = d.home.windows;
	const stat = (label: string, c: number | undefined, humidity: number | undefined): Block[] =>
		c === undefined
			? []
			: [
					{
						type: 'stat',
						label,
						value: Math.round(c * 10) / 10,
						unit: '°C',
						...(humidity !== undefined ? { note: `${Math.round(humidity)}% humidity` } : {})
					}
				];
	return {
		id: 'home',
		title: 'Home',
		columns: 3,
		blocks: [
			...stat('Inside', w.insideC, w.insideHumidity),
			...stat('Outside', w.outsideC, w.outsideHumidity),
			{ type: 'stat', label: 'Windows', value: WINDOWS[w.advice], note: w.why || undefined },
			{ type: 'text', span: 3, text: d.home.summary }
		]
	};
}

/** How long before leaving the countdown bar starts filling. */
const LEAVE_BAR_MINS = 30;

/** A kid bus still worth leaving for: its trip, the departure, and when to walk out (the bus less the walk). */
interface Catch {
	report: TripReport;
	d: TripReport['departures'][number];
	leaveAt: Date;
}

/** "School bus", from the trip's label. */
const busLabel = (r: TripReport) => `${capitalise(r.trip.label)} bus`;
const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

const walkOf = (r: TripReport) => r.trip.walkMins ?? 0;
const leaveFor = (r: TripReport, d: Catch['d']) =>
	new Date(d.estimatedAt.getTime() - walkOf(r) * 60_000);

/** How long a passed leave time stays up, so the receiver shows "Leave now" before moving on. */
const LEAVE_NOW_MINS = 5;

/**
 * Kid buses not cancelled whose leave time is still ahead (or passed less than
 * `graceMins` ago), soonest first; `kid` keeps only that kid's trips.
 */
function catchable(trips: TripReport[], now: Date, kid?: string, graceMins = 0): Catch[] {
	return trips
		.filter((r) => !kid || r.kids.includes(kid))
		.flatMap((report) =>
			report.departures
				.filter((d) => !d.cancelled)
				.map((d) => ({ report, d, leaveAt: leaveFor(report, d) }))
		)
		.filter((c) => c.leaveAt.getTime() > now.getTime() - graceMins * 60_000)
		.sort((a, b) => a.leaveAt.getTime() - b.leaveAt.getTime());
}

/** Whole minutes a departure runs behind its timetable; null when on time or early. */
export function lateMins(d: Pick<Catch['d'], 'scheduledAt' | 'estimatedAt'>): number | null {
	const n = Math.round((d.estimatedAt.getTime() - d.scheduledAt.getTime()) / 60_000);
	return n >= 1 ? n : null;
}

/** "M30 at 7:52am", and the walk when there is one. */
function busNote(c: Catch): string {
	const walk = walkOf(c.report);
	return `${c.d.route} at ${sydneyTimeCompact(c.d.estimatedAt)}${walk ? ` · ${walk} min walk` : ''}`;
}

/**
 * The next kid bus to leave for, as a countdown: "School bus" in N min, "501
 * at 8:04". With the trip's walk set it counts to when to leave; without, to
 * the bus. Says how late the bus is and which one comes after it.
 */
function leaveBlock(trips: TripReport[], now: Date): Block | null {
	const next = catchable(trips, now, undefined, LEAVE_NOW_MINS)[0];
	if (!next) return null;
	const label = busLabel(next.report);
	const late = lateMins(next.d);
	const after = next.report.departures.find(
		(d) => !d.cancelled && d.estimatedAt.getTime() > next.d.estimatedAt.getTime()
	);
	return {
		type: 'leave',
		at: next.leaveAt.toISOString(),
		label,
		note: busNote(next),
		from: new Date(next.leaveAt.getTime() - LEAVE_BAR_MINS * 60_000).toISOString(),
		...(late ? { late } : {}),
		...(after ? { next: { at: after.estimatedAt.toISOString(), note: after.route } } : {})
	};
}

/**
 * One kid's leave time for school, for their column header (in place of their
 * hours). Only on a school day, before school starts, and only for a trip with
 * a walk set: without one the board stays as it was, hours in the header.
 */
function kidLeave(trips: TripReport[], kid: string, now: Date, schoolStart: Date | undefined) {
	if (!schoolStart) return null;
	const c = catchable(
		trips.filter((r) => r.trip.walkMins),
		now,
		kid,
		LEAVE_NOW_MINS
	)[0];
	if (!c || c.leaveAt.getTime() >= schoolStart.getTime()) return null;
	const late = lateMins(c.d);
	return { at: c.leaveAt.toISOString(), ...(late ? { late } : {}) };
}

/** A bus this late goes up as a banner. */
export const LATE_BANNER_MINS = 5;
/** How long a banner stays: past the next minute's send, so it holds while the bus is late and goes soon after. */
const BANNER_SECONDS = 90;

/**
 * A banner when the bus a kid trip would take next is cancelled, or running
 * `LATE_BANNER_MINS` or more late. The earliest such trip wins; null when the
 * buses are fine, in the evening, on a day with no school (weekends,
 * holidays), or once every kid's school has started.
 */
export function busBanner(
	d: Pick<TvData, 'trips' | 'evening' | 'school'>,
	now: Date
): Banner | null {
	const lastStart = Math.max(...d.school.map((s) => s.periods[0]?.start.getTime() ?? 0), 0);
	if (d.evening || now.getTime() >= lastStart) return null;
	const issues = d.trips.flatMap((report): { at: number; banner: Omit<Banner, 'seconds'> }[] => {
		const first = report.departures
			.filter((dep) => leaveFor(report, dep).getTime() > now.getTime())
			.sort((a, b) => a.estimatedAt.getTime() - b.estimatedAt.getTime())[0];
		if (!first) return [];
		const label = busLabel(report);
		const bus = `the ${first.route} at ${sydneyTimeCompact(first.scheduledAt)}`;
		if (first.cancelled) {
			const next = catchable([report], now)[0];
			return [
				{
					at: first.scheduledAt.getTime(),
					banner: {
						text: `${label}: ${bus} is cancelled.${next ? ` Next: ${busNote(next)}.` : ''}`,
						tone: 'bad'
					}
				}
			];
		}
		const late = lateMins(first);
		return late && late >= LATE_BANNER_MINS
			? [
					{
						at: first.scheduledAt.getTime(),
						banner: { text: `${label}: ${bus} is ${late} min late.`, tone: 'warn' }
					}
				]
			: [];
	});
	const first = issues.sort((a, b) => a.at - b.at)[0];
	return first ? { ...first.banner, seconds: BANNER_SECONDS } : null;
}

/** The longest puzzle question or answer that fits the bottom row in two lines; a longer one leaves the row off that day. */
export const PUZZLE_CHARS = 160;
/** When there's no school-bus target to go by, the answer shows at this Sydney time. */
const REVEAL_FALLBACK = '08:00';

/**
 * When the puzzle's answer shows: a minute before the first planned leave,
 * from each trip's `targetTime` less its walk. Fixed for the day, so the answer
 * doesn't hide again as live bus times move.
 */
export function revealAt(trips: TripReport[], day: string): Date {
	const anchor = sydneyNoon(day);
	const leaves = trips
		.filter((r) => r.trip.targetTime)
		.map((r) => sydneyTimeOnDay(r.trip.targetTime!, anchor).getTime() - walkOf(r) * 60_000);
	const first = leaves.length
		? Math.min(...leaves)
		: sydneyTimeOnDay(REVEAL_FALLBACK, anchor).getTime();
	return new Date(first - 60_000);
}

/** The answer's first sentence: puzzles.json answers go on to explain, which the row has no room for. */
function shortAnswer(answer: string): string {
	return answer.split(/(?<=[.!?])\s+/)[0];
}

/** The day's puzzle as one line across the bottom, with its answer to come; null when there's none or it won't fit. */
function puzzleBlock(d: TvData, span: number): Block | null {
	const p = d.puzzle;
	const answer = p && shortAnswer(p.answer);
	if (!p || !answer || p.question.length > PUZZLE_CHARS || answer.length > PUZZLE_CHARS)
		return null;
	return {
		type: 'text',
		span,
		title: 'Puzzle',
		text: p.question,
		reveal: { at: revealAt(d.trips, d.day).toISOString(), text: answer }
	};
}

/**
 * The kids' notices merged into one ticker, newest first: a notice on more
 * than one kid's list shows once, tagged with those kids, or untagged ("All")
 * when every kid has it. Null when there are none.
 */
export function tickerBlock(d: Pick<TvData, 'schoolNotices' | 'kids'>, span: number): Block | null {
	const byId = new Map<number, { title: string; kids: string[] }>();
	for (const { kid, notices } of d.schoolNotices)
		for (const n of notices) {
			const seen = byId.get(n.id);
			if (seen) seen.kids.push(kid);
			else byId.set(n.id, { title: n.title, kids: [kid] });
		}
	if (!byId.size) return null;
	const items = [...byId]
		.sort(([a], [b]) => b - a)
		.map(([, n]) => ({
			text: n.title,
			...(d.kids.length > 1 && n.kids.length === d.kids.length ? {} : { who: n.kids })
		}));
	return { type: 'text', span, title: 'Notices', text: '', ticker: items };
}

/** One kid's column: school hours and nudge, school dates coming up, their events today, their chores. */
function personBlock(d: TvData, kid: string, now: Date, span: number): Block {
	const periods = d.school.find((s) => s.kid === kid)?.periods ?? [];
	const dates = (d.schoolEvents.find((s) => s.kid === kid)?.events ?? []).map((e) => ({
		// An event already running shows from today; the receiver hides past dates.
		date: e.from < d.day ? d.day : e.from,
		title: e.title
	}));
	const events = dayEvents(d, now)
		.filter((e) => parseEventPeople(e.summary, d.family).includes(kid))
		.map((e) => eventOut(e, d.family));
	const chores = d.chores.find((c) => c.person === kid)?.chores ?? [];
	const nudge = periods.length ? sportsNudge(periods) : null;
	const leave = kidLeave(d.trips, kid, now, periods[0]?.start);
	const note = d.notes[0];
	return {
		type: 'person',
		span,
		name: kid,
		...(periods.length
			? {
					hours: {
						start: periods[0].start.toISOString(),
						end: periods.at(-1)!.end.toISOString(),
						label: 'School'
					}
				}
			: {}),
		...(leave ? { leave } : {}),
		...(note
			? {
					note: {
						title: note.title,
						text: note.headline ? `${note.headline} ${note.line}` : note.line
					}
				}
			: {}),
		...(nudge ? { nudge } : {}),
		...(dates.length ? { dates } : {}),
		...(events.length ? { events } : {}),
		...(chores.length ? { chores: chores.map((text) => ({ text })) } : {})
	};
}

/**
 * The morning board: a strip of clock, the bus countdown, weather with what to
 * wear and today's trace, and the quote; then one column per kid. Daytime only
 * (in the evening Today already looks at tomorrow).
 */
function morning(d: TvData, now: Date): Screen | null {
	if (d.evening || !d.kids.length) return null;
	// The receiver's grid is at most 4 wide: two kids take two columns each,
	// three take a column each of three, and the strip fills the same width.
	const columns = d.kids.length === 3 ? 3 : 4;
	const span = d.kids.length <= 2 ? 4 / d.kids.length : 1;
	const strip = [
		{ type: 'clock' } as Block,
		leaveBlock(d.trips, now),
		weatherBlock(d.weather, d.headline, now, { wear: d.wear, rain: d.rain }),
		d.quote ? ({ type: 'text', title: 'Quote', text: quoteText(d.quote) } as Block) : null
	]
		.filter((b) => b !== null)
		.slice(0, columns);
	// A short strip (no bus, no quote) stretches its last block to the row's end.
	const last = strip.at(-1)!;
	strip[strip.length - 1] = { ...last, span: columns - strip.length + 1 } as Block;
	// Short rows along the bottom: the puzzle, then the school notices ticker. Each is left off when empty.
	const bottom = [
		{ block: puzzleBlock(d, columns), weight: 1.8 },
		{ block: tickerBlock(d, columns), weight: 1.4 }
	].filter((r) => r.block !== null);
	return {
		id: 'morning',
		title: 'Morning',
		columns,
		rows: [5, 8, ...bottom.map((r) => r.weight)],
		blocks: [
			...strip,
			...d.kids.map((kid) => personBlock(d, kid, now, span)),
			...bottom.map((r) => r.block!)
		]
	};
}

/** Muted colours for people, in family order: kids first. Dim enough to sit on an OLED all day. */
const PEOPLE_COLOURS = ['#7fa7c9', '#c99ab8', '#9cc79a', '#d9b77e', '#b0a4d6', '#d69a8c'];

/** A colour per person for the receiver's `theme.people`: the kids, then the rest of the family. */
export function peopleColours(d: Pick<TvData, 'kids' | 'family'>): Record<string, string> {
	const names = [...new Set([...d.kids, ...d.family.map((f) => f.name)])].slice(
		0,
		PEOPLE_COLOURS.length
	);
	return Object.fromEntries(names.map((n, i) => [n, PEOPLE_COLOURS[i]]));
}

/** The screen a TV should be on: the kids' columns until school's out on a school day, then Today. */
export function defaultScreen(d: Pick<TvData, 'evening' | 'kids'>, now: Date): string {
	return !d.evening && d.kids.length && sydneyHour(now) < SCHOOL_UNTIL_HOUR ? 'morning' : 'today';
}

/**
 * How bright the board is (the receiver's theme): bright 06:00–10:00, when the
 * room is in daylight and the family reads it from across it (KO, 18 Nov: too
 * dark in the morning); dim 21:00–06:00, so the OLED isn't a lamp at night.
 */
export function brightnessAt(now: Date): 'dim' | 'normal' | 'bright' {
	const h = sydneyHour(now);
	if (h >= 6 && h < 10) return 'bright';
	if (h >= 21 || h < 6) return 'dim';
	return 'normal';
}

/** Morning (by day), Today, Week and Home (when the house is connected), then `extra` (a screen put up from chat). */
export function buildScreens(d: TvData, now: Date, extra: Screen[] = []): Screen[] {
	return [morning(d, now), today(d, now), week(d, now), house(d), ...extra].filter(
		(s) => s !== null
	);
}
