/**
 * Google Calendar tool. Uses better-auth's stored OAuth tokens (no manual
 * token files). Auto-refreshes via `auth.api.getAccessToken()`.
 *
 * Setup once:
 *   1. /admin → Sign in with Google (grants calendar.readonly scope)
 *   2. Add the Family calendar ID to chota.config.ts → calendar.id
 *      (run `getCalendars()` from a script or admin to see your IDs)
 *
 * After that this tool just works.
 */
import { google, calendar_v3 } from 'googleapis';
import { OAuth2Client } from 'google-auth-library';
import { auth } from '#lib/server/auth.ts';
import { getConfig } from '#lib/server/config.ts';
import { db } from '#lib/server/db/index.ts';
import { account } from '#lib/server/db/auth.schema.ts';
import { log } from '#lib/server/log.ts';
import { withTtl } from '#lib/server/cache.ts';
import { eq } from 'drizzle-orm';
import { SYDNEY_TZ, sydneyDayOfWeek, sydneyTimeOnDay, sydneyYMD, ymdAddDays } from '#lib/time.ts';

export interface CalendarEvent {
	id: string;
	summary: string;
	description?: string;
	location?: string;
	/** Sydney-local Date for timed events; midnight Sydney for all-day. */
	start: Date;
	end: Date;
	isAllDay: boolean;
	htmlLink?: string;
}

export type CalendarRange = 'today' | 'tomorrow' | 'week' | 'next_week' | 'weekend';

export interface GetCalendarOptions {
	range?: CalendarRange;
	/** Override config.calendar.id (e.g. for testing a different cal). */
	calendarId?: string;
}

// The family calendar per range, through the house cache: fresh for 20 minutes,
// concurrent reads share one fetch, and a failed refetch serves the last good
// copy for up to 6 more hours. Without a limit, Friday's 06:45 read of
// `weekend` was still being served to the 18:00 weekend sheet. The Sydney date
// is part of the key, so yesterday's copy can't be served as today's. A custom
// calendarId bypasses the cache (it's per-test/per-debug, not the shared path).
const cached = withTtl(
	'calendar',
	async (range: CalendarRange, _ymd: string) => {
		const { timeMin, timeMax } = rangeFor(range, new Date());
		const events = await fetchEventsList(timeMin, timeMax);
		log('calendar', `${events.length} events for range=${range}`);
		return events;
	},
	{ ttl: 20 * 60_000, maxStale: 6 * 60 * 60_000 }
);

/** Read events for a range (cached 20 minutes). */
export async function getCalendar(opts: GetCalendarOptions = {}): Promise<CalendarEvent[]> {
	const range = opts.range ?? 'today';
	if (opts.calendarId) return refreshCalendar(range, opts.calendarId);
	return (await cached(range, sydneyYMD(new Date()))).value;
}

/** Fetch now and replace the cached copy. Called by the calendar-refresh job.
 *  Throws when the fetch failed, even though readers still get the last good
 *  copy: the job must see the failure to alert on it. */
export async function refreshCalendar(
	range: CalendarRange = 'today',
	customCalendarId?: string
): Promise<CalendarEvent[]> {
	if (customCalendarId) {
		const { timeMin, timeMax } = rangeFor(range, new Date());
		return fetchEventsList(timeMin, timeMax, customCalendarId);
	}
	const got = await cached.refresh(range, sydneyYMD(new Date()));
	if (got.stale)
		throw new Error(`calendar refresh failed for range=${range}; serving the last copy`);
	return got.value;
}

/**
 * Fetch events between two arbitrary Sydney-local moments. Bypasses the
 * range-keyed cache — used by the agent-tool wrapper when the LLM passes a
 * specific date like `2026-06-01`. Per-day calls aren't frequent enough to
 * need their own cache.
 */
export async function getCalendarBetween(
	start: Date,
	end: Date,
	customCalendarId?: string
): Promise<CalendarEvent[]> {
	const events = await fetchEventsList(start, end, customCalendarId);
	log(
		'calendar',
		`${events.length} events between ${start.toISOString()} and ${end.toISOString()}`
	);
	return events;
}

export interface SearchEventsOptions {
	/** Words to find — Google's free-text search over title, description,
	 *  location and attendees ("opera" finds an event at the Opera House). */
	query: string;
	/** Search ahead from `now` (default) or back from it. */
	direction?: 'upcoming' | 'past';
	/** Window in days. Default 365. */
	days?: number;
	/** Override config.calendar.id (e.g. for testing). */
	calendarId?: string;
	/** Anchor for the window. Defaults to `new Date()`. */
	now?: Date;
}

/**
 * Find events matching `query` with the Calendar API's own `q` search, so a
 * word in the location or description counts, not just the title. Used by
 * the agent tool for "when's our next X" / "when did we last X". Results are
 * in start order; for `past` the caller usually wants the last few.
 */
export async function searchEvents(opts: SearchEventsOptions): Promise<CalendarEvent[]> {
	const { query, direction = 'upcoming', days = 365, calendarId, now = new Date() } = opts;
	const q = query.trim();
	if (!q) return [];
	const span = days * 86_400_000;
	const [start, end] =
		direction === 'past'
			? [new Date(now.getTime() - span), now]
			: [now, new Date(now.getTime() + span)];
	const matches = await fetchEventsList(start, end, calendarId, q);
	log('calendar', `search "${q}" ${direction} ${days}d → ${matches.length} matches`);
	return matches;
}

/** Shared core: auth + Google API call + transform. No caching, no logging. */
async function fetchEventsList(
	timeMin: Date,
	timeMax: Date,
	customCalendarId?: string,
	q?: string
): Promise<CalendarEvent[]> {
	const calendarId = customCalendarId ?? getConfig().calendar?.id;
	if (!calendarId) {
		throw new Error(
			'Set calendar.id in chota.config.ts. List your calendars from /admin or via getCalendarList().'
		);
	}

	const accessToken = await getStoredGoogleToken();
	if (!accessToken) {
		throw new Error('No Google account connected. Visit /admin and click "Sign in with Google".');
	}

	const client = new OAuth2Client();
	client.setCredentials({ access_token: accessToken });

	const cal = google.calendar({ version: 'v3', auth: client });
	const res = await cal.events.list(
		{
			calendarId,
			timeMin: timeMin.toISOString(),
			timeMax: timeMax.toISOString(),
			singleEvents: true,
			orderBy: 'startTime',
			maxResults: 250,
			...(q ? { q } : {})
		},
		// Readers of a range share one fetch, so a hung call would hold them all
		// (the 06:45 brief fires in the same minute as the refresh job).
		{ timeout: 15_000 }
	);

	return (res.data.items ?? []).map(toEvent);
}

/** What `insertEvent` adds: one event, or one weekly repeat. Times are Sydney. */
export interface EventToAdd {
	/** Worked out from the event itself, so the same event added twice is one event. */
	id: string;
	summary: string;
	location?: string;
	description?: string;
	/** `YYYY-MM-DD`, the first day. */
	date: string;
	/** `HH:MM`; leave out both for an all-day event. */
	start?: string;
	end?: string;
	/** An RRULE line, e.g. `RRULE:FREQ=WEEKLY;BYDAY=MO,TH;UNTIL=20270320T125959Z`. */
	rrule?: string;
}

/** Calendar access is read-only until someone signs in again with the wider scope. */
export class NeedsSignIn extends Error {}

/** Google's answer when the sign-in lacks the calendar.events permission. */
export function isPermissionError(err: unknown): boolean {
	const e = err as { code?: number; status?: number; message?: string };
	return (
		(e?.code === 403 || e?.status === 403) &&
		/insufficient|scope|permission/i.test(e?.message ?? '')
	);
}

/**
 * Add one event to the family calendar. Returns `'added'`, or `'exists'` when
 * an event with this id is already there (Google answers 409), which is how a
 * resent request stays one event.
 */
export async function insertEvent(e: EventToAdd): Promise<'added' | 'exists'> {
	const calendarId = getConfig().calendar?.id;
	if (!calendarId) throw new Error('Set calendar.id in chota.config.ts.');
	const accessToken = await getStoredGoogleToken();
	if (!accessToken) throw new NeedsSignIn('No Google account connected. Sign in at /login.');
	const client = new OAuth2Client();
	client.setCredentials({ access_token: accessToken });
	const cal = google.calendar({ version: 'v3', auth: client });
	const when = (hhmm: string | undefined) =>
		hhmm ? { dateTime: `${e.date}T${hhmm}:00`, timeZone: SYDNEY_TZ } : { date: e.date };
	try {
		await cal.events.insert(
			{
				calendarId,
				requestBody: {
					id: e.id,
					summary: e.summary,
					location: e.location,
					description: e.description,
					start: when(e.start),
					// An all-day event ends the next day (exclusive).
					end: e.start ? when(e.end ?? e.start) : { date: ymdAddDays(e.date, 1) },
					...(e.rrule ? { recurrence: [e.rrule] } : {})
				}
			},
			{ timeout: 15_000 }
		);
		return 'added';
	} catch (err) {
		if (
			(err as { code?: number; status?: number }).code === 409 ||
			(err as { status?: number }).status === 409
		)
			return 'exists';
		// Asked, not pre-checked: better-auth leaves the stored scope as it was at
		// the first sign-in, so the row says read-only after a wider re-consent.
		if (isPermissionError(err))
			throw new NeedsSignIn(
				'chota can only read the calendar. A parent needs to sign in again at /login.'
			);
		throw err;
	}
}

/** Lists all calendars the connected user has access to. Helper for picking calendar.id. */
export async function getCalendarList(): Promise<
	{ id: string; summary: string; primary: boolean; accessRole: string }[]
> {
	const accessToken = await getStoredGoogleToken();
	if (!accessToken) {
		throw new Error('No Google account connected. Visit /admin and click "Sign in with Google".');
	}
	const client = new OAuth2Client();
	client.setCredentials({ access_token: accessToken });
	const cal = google.calendar({ version: 'v3', auth: client });
	const res = await cal.calendarList.list();
	return (res.data.items ?? []).map((c) => ({
		id: c.id ?? '',
		summary: c.summary ?? '(no name)',
		primary: c.primary ?? false,
		accessRole: c.accessRole ?? '?'
	}));
}

// ────────────────────────────────────────────────────────────────────────────
// Internals
// ────────────────────────────────────────────────────────────────────────────

/**
 * Phase 1: single-user kiosk. Find the first Google account in the DB and
 * use its access token. better-auth auto-refreshes via getAccessToken().
 *
 * Phase 3 (multi-user): swap to per-request session lookup so each user
 * sees their own calendar.
 */
async function getStoredGoogleToken(): Promise<string | null> {
	const rows = await db.select().from(account).where(eq(account.providerId, 'google')).limit(1);
	const acct = rows[0];
	if (!acct) return null;

	const result = await auth.api.getAccessToken({
		body: { accountId: acct.id, userId: acct.userId }
	});
	return result.accessToken ?? null;
}

/**
 * Day boundaries are Sydney-local — `setHours()` would use the server's
 * local TZ, which gives wrong-day events when the kiosk runs in UTC.
 */
function rangeFor(range: CalendarRange, now: Date): { timeMin: Date; timeMax: Date } {
	const startOfSydneyDay = (d: Date) => sydneyTimeOnDay('00:00', d);
	const endOfSydneyDay = (d: Date) => sydneyTimeOnDay('23:59', d);
	const addDays = (d: Date, n: number) => new Date(d.getTime() + n * 86_400_000);

	switch (range) {
		case 'today': {
			return { timeMin: startOfSydneyDay(now), timeMax: endOfSydneyDay(now) };
		}
		case 'tomorrow': {
			const tom = addDays(now, 1);
			return { timeMin: startOfSydneyDay(tom), timeMax: endOfSydneyDay(tom) };
		}
		case 'week': {
			// From now → end of Sydney day 7 days out
			return { timeMin: now, timeMax: endOfSydneyDay(addDays(now, 7)) };
		}
		case 'next_week': {
			// Days until next Monday (Sydney): if today's Sydney day is Mon, next Mon = +7
			const dayMap: Record<string, number> = {
				Mon: 1,
				Tue: 2,
				Wed: 3,
				Thu: 4,
				Fri: 5,
				Sat: 6,
				Sun: 7
			};
			const daysToNextMon = 8 - (dayMap[sydneyDayOfWeek(now)] ?? 1);
			const start = addDays(now, daysToNextMon);
			const end = addDays(start, 6);
			return { timeMin: startOfSydneyDay(start), timeMax: endOfSydneyDay(end) };
		}
		case 'weekend': {
			// The closest upcoming Sat 00:00 → Sun 23:59. If today is already
			// the weekend, start from today (so "what's on this weekend" on
			// Sat morning still includes Sat afternoon + Sun).
			const dayMap: Record<string, number> = {
				Mon: 1,
				Tue: 2,
				Wed: 3,
				Thu: 4,
				Fri: 5,
				Sat: 6,
				Sun: 7
			};
			const todayDay = dayMap[sydneyDayOfWeek(now)] ?? 1;
			const daysToSat = todayDay >= 6 ? 0 : 6 - todayDay;
			const daysToSun = 7 - todayDay;
			const start = daysToSat === 0 ? now : addDays(now, daysToSat);
			const end = addDays(now, daysToSun);
			return { timeMin: startOfSydneyDay(start), timeMax: endOfSydneyDay(end) };
		}
	}
}

function toEvent(e: calendar_v3.Schema$Event): CalendarEvent {
	const startStr = e.start?.dateTime ?? e.start?.date ?? '';
	const endStr = e.end?.dateTime ?? e.end?.date ?? '';
	return {
		id: e.id ?? '',
		summary: e.summary ?? '(no title)',
		description: e.description ?? undefined,
		location: e.location ?? undefined,
		start: new Date(startStr),
		end: new Date(endStr),
		isAllDay: !!e.start?.date && !e.start?.dateTime,
		htmlLink: e.htmlLink ?? undefined
	};
}
