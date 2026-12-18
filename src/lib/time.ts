/**
 * Sydney-local time helpers. Pure functions, plain TS, no Svelte deps.
 *
 * The kiosk is in Sydney; everything human-facing should be Sydney local
 * regardless of where the server runs. Use these instead of inlining
 * Intl.DateTimeFormat calls — keeps timezone logic in one place and
 * handles DST (AEST +10:00 / AEDT +11:00) correctly.
 */
import type { DayOfWeek } from '#lib/config.ts';

/** The kiosk's time zone. Import this rather than writing the name out. */
export const SYDNEY_TZ = 'Australia/Sydney';

/** "Mon" | "Tue" | ... | "Sun" — short weekday in Sydney local. */
export function sydneyDayOfWeek(d: Date = new Date()): DayOfWeek {
	return new Intl.DateTimeFormat('en-AU', { timeZone: SYDNEY_TZ, weekday: 'short' }).format(
		d
	) as DayOfWeek;
}

export function sydneyHour(d: Date = new Date()): number {
	return parseInt(
		new Intl.DateTimeFormat('en-US', {
			timeZone: SYDNEY_TZ,
			hour: 'numeric',
			hour12: false
		}).format(d),
		10
	);
}

/** "08:42" — 24h, zero-padded. */
export function sydneyHHMM(d: Date = new Date()): string {
	return new Intl.DateTimeFormat('en-AU', {
		timeZone: SYDNEY_TZ,
		hour: '2-digit',
		minute: '2-digit',
		hour12: false
	}).format(d);
}

/** "2026-05-09" — ISO date, useful for keys + ISO date construction. */
export function sydneyYMD(d: Date = new Date()): string {
	return new Intl.DateTimeFormat('en-CA', {
		timeZone: SYDNEY_TZ,
		year: 'numeric',
		month: '2-digit',
		day: '2-digit'
	}).format(d);
}

/** "8:42 am" — short 12h, glanceable. */
export function sydneyTimeShort(d: Date = new Date()): string {
	return new Intl.DateTimeFormat('en-AU', {
		timeZone: SYDNEY_TZ,
		hour: 'numeric',
		minute: '2-digit',
		hour12: true
	}).format(d);
}

/**
 * "4pm" / "5:30pm" / "12am" — most compact 12h format, no space, no leading
 * zero, drops `:00` minutes. Use this for printout + dashboard rows.
 */
export function sydneyTimeCompact(d: Date = new Date()): string {
	const parts = new Intl.DateTimeFormat('en-US', {
		timeZone: SYDNEY_TZ,
		hour: 'numeric',
		minute: '2-digit',
		hour12: true
	}).formatToParts(d);
	const h = parts.find((p) => p.type === 'hour')?.value ?? '?';
	const m = parts.find((p) => p.type === 'minute')?.value ?? '00';
	const dp = (parts.find((p) => p.type === 'dayPeriod')?.value ?? 'AM').toLowerCase();
	return m === '00' ? `${h}${dp}` : `${h}:${m}${dp}`;
}

/**
 * "4-5:15pm" / "11am-1:30pm" / "9am" — collapses am/pm suffix when both
 * sides share it. Returns just the start when end <= start (zero-length or
 * missing). All-day handled by caller.
 */
export function sydneyTimeRange(start: Date, end: Date): string {
	if (end.getTime() <= start.getTime()) return sydneyTimeCompact(start);
	const s = sydneyTimeCompact(start);
	const e = sydneyTimeCompact(end);
	const sSuffix = s.slice(-2);
	const eSuffix = e.slice(-2);
	if (sSuffix === eSuffix) return `${s.slice(0, -2)}-${e}`;
	return `${s}-${e}`;
}

/** "Friday 9 May" — long weekday + day + month, no year. */
export function sydneyDateLong(d: Date = new Date()): string {
	return new Intl.DateTimeFormat('en-AU', {
		timeZone: SYDNEY_TZ,
		weekday: 'long',
		day: 'numeric',
		month: 'long'
	}).format(d);
}

/** "Tue 26 May" — abbreviated weekday + day + abbreviated month. */
export function sydneyDateMedium(d: Date = new Date()): string {
	return new Intl.DateTimeFormat('en-AU', {
		timeZone: SYDNEY_TZ,
		weekday: 'short',
		day: 'numeric',
		month: 'short'
	}).format(d);
}

/** "Thu 9th May" — short weekday + day with English ordinal + short month. */
export function sydneyDateShort(d: Date = new Date()): string {
	const day = parseInt(
		new Intl.DateTimeFormat('en-AU', { timeZone: SYDNEY_TZ, day: 'numeric' }).format(d),
		10
	);
	const weekday = new Intl.DateTimeFormat('en-AU', {
		timeZone: SYDNEY_TZ,
		weekday: 'short'
	}).format(d);
	const month = new Intl.DateTimeFormat('en-AU', { timeZone: SYDNEY_TZ, month: 'short' }).format(d);
	return `${weekday} ${day}${ordinal(day)} ${month}`;
}

/** `YYYY-MM-DD` plus `n` calendar days (negative goes back). Calendar
 *  arithmetic, not instant + 24h, so a 23- or 25-hour DST day can't skip one. */
export function ymdAddDays(ymd: string, n: number): string {
	const [y, m, d] = ymd.split('-').map(Number);
	return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/** The next Monday-to-Friday date after `ymd`. */
export function ymdNextWeekday(ymd: string): string {
	let day = ymdAddDays(ymd, 1);
	while (['Sat', 'Sun'].includes(sydneyDayOfWeek(sydneyNoon(day)))) day = ymdAddDays(day, 1);
	return day;
}

/** Whole calendar days from `from` to `to` (both `YYYY-MM-DD`); negative if `to` is earlier. */
export function ymdDiffDays(from: string, to: string): number {
	return Math.round((Date.parse(`${to}T00:00:00Z`) - Date.parse(`${from}T00:00:00Z`)) / 86_400_000);
}

/** The Sydney date `n` days from `d`'s Sydney date: 1 = tomorrow, -1 = yesterday. */
export function sydneyYMDOffset(n: number, d: Date = new Date()): string {
	return ymdAddDays(sydneyYMD(d), n);
}

/**
 * Build a Date at the given HH:MM Sydney local time on the same Sydney
 * calendar date as `anchor`. Handles DST correctly by reading the actual
 * UTC offset for that moment.
 */
export function sydneyTimeOnDay(hhmm: string, anchor: Date = new Date()): Date {
	const [h, m] = hhmm.split(':').map(Number);
	const ymd = sydneyYMD(anchor);
	return new Date(`${ymd}T${pad(h)}:${pad(m)}:00${sydneyOffset(anchor)}`);
}

/**
 * An instant on a Sydney calendar date (`YYYY-MM-DD`): noon AEST, which is
 * 12:00 or 13:00 local — always the same Sydney date, either side of a DST
 * change. Use it to ask "which weekday / which term is this date".
 */
export function sydneyNoon(ymd: string): Date {
	return new Date(`${ymd}T12:00:00+10:00`);
}

/** Returns the Sydney UTC offset for the given moment, e.g. "+10:00" or "+11:00". */
export function sydneyOffset(d: Date = new Date()): string {
	const parts = new Intl.DateTimeFormat('en-GB', {
		timeZone: SYDNEY_TZ,
		timeZoneName: 'longOffset'
	}).formatToParts(d);
	const tzName = parts.find((p) => p.type === 'timeZoneName')?.value ?? 'GMT+10:00';
	const m = /GMT([+-])(\d{1,2})(?::(\d{2}))?/.exec(tzName);
	if (!m) return '+10:00';
	return `${m[1]}${pad(parseInt(m[2], 10))}:${m[3] ?? '00'}`;
}

function ordinal(n: number): string {
	const v = n % 100;
	if (v >= 11 && v <= 13) return 'th';
	const last = n % 10;
	return last === 1 ? 'st' : last === 2 ? 'nd' : last === 3 ? 'rd' : 'th';
}

function pad(n: number): string {
	return n.toString().padStart(2, '0');
}

/** The start of `now`'s Sydney day. Midnight's own offset, taken from the day
 *  before: on a daylight-saving day the clocks change at 2 or 3 am, so midnight
 *  still has the evening before's offset. */
export function sydneyMidnight(now: Date = new Date()): Date {
	const ymd = sydneyYMD(now);
	return new Date(`${ymd}T00:00:00${sydneyOffset(sydneyNoon(ymdAddDays(ymd, -1)))}`);
}

/** "just now", "4m ago", "3h ago", "2d ago": how long since `then`. */
export function ago(then: Date | string | undefined, now: Date = new Date()): string {
	if (!then) return '—';
	const min = Math.floor((now.getTime() - new Date(then).getTime()) / 60_000);
	if (min < 1) return 'just now';
	if (min < 60) return `${min}m ago`;
	const hr = Math.floor(min / 60);
	if (hr < 24) return `${hr}h ago`;
	return `${Math.floor(hr / 24)}d ago`;
}
