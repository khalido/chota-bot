/**
 * Adding events to the family calendar from chat, with a parent's yes first.
 *
 * The agent's `calendar_add` tool calls `requestEvents`: the events are checked
 * against the calendar (already there? clashing with something?), saved as a
 * request, and a card is sent for approval. A parent's request gets its card in
 * the same WhatsApp chat; anyone else's goes to each parent's WhatsApp. Only a
 * parent's 👍 on a card adds them: a reaction is something the channel sees a
 * person do, so text in a forwarded PDF or page can't approve anything. 👎, or
 * a parent saying no in chat (`declineRequest`), declines. Whoever asked hears
 * the answer where they asked.
 *
 * Who may decide is checked here, from the channel's sender, never from model
 * input: only a parent, only on a pending request less than a week old.
 */
import { createHash } from 'node:crypto';
import { and, desc, eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { calendarRequest } from '#lib/server/db/schema.ts';
import { findMember, getFamily } from '#lib/server/config.ts';
import { getCalendarBetween, insertEvent, type CalendarEvent } from '#lib/server/tools/calendar.ts';
import { log, logErr } from '#lib/server/log.ts';
import {
	sydneyDayOfWeek,
	sydneyNoon,
	sydneyTimeCompact,
	sydneyTimeOnDay,
	sydneyYMD,
	ymdAddDays
} from '#lib/time.ts';
import type { ChannelName } from '#lib/server/channels/types.ts';
import { waThreadOf } from '#lib/server/channels/whatsapp-message.ts';

const SCOPE = 'calendar';
export const MAX_EVENTS = 30;
/** The Calendar API's page size: a span with more events than this was only partly checked. */
const FETCH_CAP = 250;
const EXPIRES_MS = 7 * 24 * 60 * 60_000;
/** A timed event with no end runs this long. */
const DEFAULT_MINUTES = 60;

export const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'] as const;
export type Day = (typeof DAYS)[number];

export interface NewEvent {
	title: string;
	/** `YYYY-MM-DD`; for a repeat, the first day it may fall on. */
	date: string;
	/** `HH:MM`, Sydney. Leave out for all day. */
	start?: string;
	end?: string;
	location?: string;
	notes?: string;
	/** Weekly on these days, up to and including `until`. */
	repeat?: { days: Day[]; until: string };
}

/** A card sent for approval: a 👍 on this message decides the request. */
export interface Card {
	channel: ChannelName;
	threadId: string;
	messageId: string;
}

/** What the calendar already has around one new event. */
export interface Check {
	dates: string[];
	/** Dates it's already on the calendar (same title, same day). */
	already: string[];
	/** Other events that overlap it. */
	clashes: { date: string; title: string; time: string }[];
}

/** Sends a message the bot starts; returns its id (to match a 👍 to the card). */
export type Deliver = (
	channel: ChannelName,
	threadId: string,
	text: string
) => Promise<string | undefined>;

let deliver: Deliver | null = null;
/** The channel router registers how to send, once the channels are up. */
export function setDeliver(fn: Deliver | null) {
	deliver = fn;
}

export class RequestRefused extends Error {}

/** Who asked, as the channel router gives it. */
export interface From {
	sender: string | null;
	channel: ChannelName;
	threadId: string;
	messageId: string;
}

type Row = typeof calendarRequest.$inferSelect;

// ── Dates ───────────────────────────────────────────────────────────────────

const YMD = /^\d{4}-\d{2}-\d{2}$/;
const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/** Every date an event falls on: one, or a weekly repeat's dates (capped). */
export function datesOf(e: NewEvent): string[] {
	if (!e.repeat) return [e.date];
	const out: string[] = [];
	for (let d = e.date; d <= e.repeat.until; d = ymdAddDays(d, 1)) {
		if (e.repeat.days.includes(sydneyDayOfWeek(sydneyNoon(d)) as Day)) out.push(d);
	}
	return out;
}

/** `hhmm` plus `n` minutes, or null past midnight. */
const addMinutes = (hhmm: string, n: number) => {
	const [h, m] = hhmm.split(':').map(Number);
	const t = h * 60 + m + n;
	if (t > 23 * 60 + 59) return null;
	return `${String(Math.floor(t / 60)).padStart(2, '0')}:${String(t % 60).padStart(2, '0')}`;
};
const isDate = (s: string) => YMD.test(s) && sydneyYMD(sydneyNoon(s)) === s;

/** Checks the model's events: real dates, start before end, not in the past. */
export function validate(events: NewEvent[], today: string): NewEvent[] {
	if (!events.length) throw new RequestRefused('No events to add.');
	if (events.length > MAX_EVENTS)
		throw new RequestRefused(`At most ${MAX_EVENTS} events at a time; split the list.`);
	return events.map((e) => {
		const title = e.title.trim();
		if (!title) throw new RequestRefused('An event has no title.');
		if (!isDate(e.date)) throw new RequestRefused(`"${title}": ${e.date} isn't a date.`);
		if (e.date < today) throw new RequestRefused(`"${title}" is in the past (${e.date}).`);
		for (const t of [e.start, e.end])
			if (t !== undefined && !HHMM.test(t))
				throw new RequestRefused(`"${title}": ${t} isn't a time (HH:MM).`);
		if (e.end && !e.start) throw new RequestRefused(`"${title}" has an end but no start.`);
		const end = e.start ? (e.end ?? addMinutes(e.start, DEFAULT_MINUTES)) : undefined;
		if (e.start && !end) throw new RequestRefused(`"${title}" needs an end time.`);
		if (e.start && end! <= e.start) throw new RequestRefused(`"${title}" ends before it starts.`);
		const out: NewEvent = { ...e, title, ...(end ? { end } : {}) };
		if (e.repeat) {
			if (!e.repeat.days.length || !isDate(e.repeat.until) || e.repeat.until < e.date)
				throw new RequestRefused(
					`"${title}": the repeat needs days and an end date after it starts.`
				);
			if (e.repeat.until > ymdAddDays(today, 366))
				throw new RequestRefused(`"${title}": a repeat can run a year at most.`);
			const dates = datesOf(out);
			if (!dates.length) throw new RequestRefused(`"${title}" never falls on those days.`);
			// The first instance is the event's own date, so start on a day it repeats.
			out.date = dates[0];
		}
		return out;
	});
}

// ── Checks ──────────────────────────────────────────────────────────────────

const words = (s: string) =>
	s
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, ' ')
		.trim();
/** The same thing, by title: one contains the other ("Volleyball" / "Volleyball training"). */
const sameTitle = (a: string, b: string) => {
	const [x, y] = [words(a), words(b)];
	return !!x && !!y && (x.includes(y) || y.includes(x));
};

/** Compare each new event's dates with what's on the calendar. */
export function check(events: NewEvent[], existing: CalendarEvent[]): Check[] {
	return events.map((e) => {
		const dates = datesOf(e);
		const out: Check = { dates, already: [], clashes: [] };
		for (const date of dates) {
			const sameDay = existing.filter((x) => sydneyYMD(x.start) === date);
			if (sameDay.some((x) => sameTitle(x.summary, e.title))) {
				out.already.push(date);
				continue;
			}
			if (!e.start) continue;
			const from = sydneyTimeOnDay(e.start, sydneyNoon(date)).getTime();
			const to = sydneyTimeOnDay(e.end!, sydneyNoon(date)).getTime();
			for (const x of sameDay) {
				if (x.isAllDay || x.start.getTime() >= to || x.end.getTime() <= from) continue;
				out.clashes.push({
					date,
					title: x.summary,
					time: `${sydneyTimeCompact(x.start)}–${sydneyTimeCompact(x.end)}`
				});
			}
		}
		return out;
	});
}

// ── The card ────────────────────────────────────────────────────────────────

const dayLabel = (ymd: string) => {
	const d = sydneyNoon(ymd);
	return `${sydneyDayOfWeek(d)} ${Number(ymd.slice(8))} ${d.toLocaleString('en-AU', { month: 'short', timeZone: 'Australia/Sydney' })}`;
};
const timeLabel = (e: NewEvent) => {
	if (!e.start) return 'all day';
	const t = (hhmm: string) => sydneyTimeCompact(sydneyTimeOnDay(hhmm, sydneyNoon(e.date)));
	return `${t(e.start)}–${t(e.end!)}`;
};

/** One line per event: when, what, where. */
export function eventLine(e: NewEvent): string {
	const when = e.repeat
		? `${e.repeat.days.join(' + ')} until ${dayLabel(e.repeat.until)}, from ${dayLabel(e.date)}`
		: dayLabel(e.date);
	return `• ${when}, ${timeLabel(e)}: ${e.title}${e.location ? ` (${e.location})` : ''}`;
}

/** The card a parent approves: the events, then anything the calendar shows. */
export function cardText(
	requester: string,
	forOthers: boolean,
	events: NewEvent[],
	checks: Check[],
	partial = false
) {
	const n = events.length;
	const head = forOthers
		? `📅 ${requester} wants to add ${n === 1 ? 'this' : `these ${n}`} to the family calendar:`
		: `📅 Add ${n === 1 ? 'this' : `these ${n}`} to the family calendar?`;
	const lines = [head, ...events.map(eventLine)];
	const notes: string[] = [];
	checks.forEach((c, i) => {
		const t = events[i].title;
		if (c.already.length)
			notes.push(
				`• ${t}: already on ${c.already.length === c.dates.length ? 'the calendar' : c.already.map(dayLabel).join(', ')}`
			);
		for (const x of c.clashes.slice(0, 3))
			notes.push(`• ${t} on ${dayLabel(x.date)} overlaps ${x.title} (${x.time})`);
		if (c.clashes.length > 3) notes.push(`• ${t}: ${c.clashes.length - 3} more overlaps`);
	});
	if (partial)
		notes.push(`• The calendar is busy then: only the first ${FETCH_CAP} events were checked.`);
	if (notes.length) lines.push('', 'Heads up:', ...notes);
	else lines.push('', 'Nothing else on at those times.');
	lines.push('', '👍 to add, 👎 to skip.');
	return lines.join('\n');
}

// ── Requests ────────────────────────────────────────────────────────────────

const parentsOnWhatsApp = () => getFamily().filter((f) => f.role === 'parent' && f.whatsapp);

/**
 * Check the events, save a request and send its card(s). Returns what the
 * agent should tell the person.
 */
export async function requestEvents(
	input: NewEvent[],
	from: From,
	now = new Date()
): Promise<{ id: number; sentTo: string; events: number; already: number; clashes: number }> {
	const member = from.sender ? findMember(from.sender) : undefined;
	if (!member) throw new RequestRefused('Only family members can add to the calendar.');
	if (!deliver) throw new Error('chat channels are not connected');
	const events = validate(input, sydneyYMD(now));

	const all = events.flatMap(datesOf).sort();
	const existing = await getCalendarBetween(
		sydneyTimeOnDay('00:00', sydneyNoon(all[0])),
		sydneyTimeOnDay('23:59', sydneyNoon(all.at(-1)!))
	);
	const checks = check(events, existing);

	// A 👍 is read on WhatsApp only, so a parent asking there gets the card in
	// the same chat; a kid, or a parent on Telegram, gets it in the parents' DMs.
	const here = member.role === 'parent' && from.channel === 'whatsapp';
	const targets: { channel: ChannelName; threadId: string }[] = here
		? [{ channel: from.channel, threadId: from.threadId }]
		: parentsOnWhatsApp().map((p) => ({ channel: 'whatsapp', threadId: waThreadOf(p.whatsapp!) }));
	if (!targets.length) throw new RequestRefused('No parent is on WhatsApp to approve it.');

	const [row] = await db
		.insert(calendarRequest)
		.values({
			requester: member.name,
			channel: from.channel,
			threadId: from.threadId,
			messageId: from.messageId,
			events: JSON.stringify(events),
			createdAt: now
		})
		.returning();

	const text = cardText(member.name, !here, events, checks, existing.length >= FETCH_CAP);
	const cards: Card[] = [];
	for (const t of targets) {
		try {
			const messageId = await deliver(t.channel, t.threadId, text);
			if (messageId) cards.push({ ...t, messageId });
		} catch (err) {
			logErr(SCOPE, `card for request ${row.id} not sent to ${t.threadId}`, err);
		}
	}
	if (!cards.length) {
		await db.delete(calendarRequest).where(eq(calendarRequest.id, row.id));
		throw new Error('the approval message could not be sent');
	}
	await db
		.update(calendarRequest)
		.set({ cards: JSON.stringify(cards) })
		.where(eq(calendarRequest.id, row.id));
	log(
		SCOPE,
		`request ${row.id}: ${member.name} asked for ${events.length} event(s); ${cards.length} card(s) sent`
	);
	return {
		id: row.id,
		sentTo: here ? 'this chat' : "the parents' WhatsApp",
		events: events.length,
		already: checks.filter((c) => c.already.length).length,
		clashes: checks.reduce((n, c) => n + c.clashes.length, 0)
	};
}

/** The event id Google stores: the same event always gets the same id. */
export function eventId(e: NewEvent): string {
	const key = [
		words(e.title),
		e.date,
		e.start ?? '',
		e.end ?? '',
		e.repeat ? `${e.repeat.days.join()}-${e.repeat.until}` : ''
	].join('|');
	// Hex is a subset of the base32hex Google allows (a–v, 0–9).
	return `chota${createHash('sha256').update(key).digest('hex').slice(0, 32)}`;
}

const RRULE_DAY: Record<Day, string> = {
	Mon: 'MO',
	Tue: 'TU',
	Wed: 'WE',
	Thu: 'TH',
	Fri: 'FR',
	Sat: 'SA',
	Sun: 'SU'
};
/** UNTIL is UTC: the end of the last day in Sydney. */
export function rruleOf(e: NewEvent): string | undefined {
	if (!e.repeat) return undefined;
	// RFC 5545: a date for an all-day series, else a UTC time.
	const until = e.start
		? sydneyTimeOnDay('23:59', sydneyNoon(e.repeat.until))
				.toISOString()
				.replace(/[-:]/g, '')
				.replace(/\.\d{3}/, '')
		: e.repeat.until.replace(/-/g, '');
	return `RRULE:FREQ=WEEKLY;BYDAY=${e.repeat.days.map((d) => RRULE_DAY[d]).join(',')};UNTIL=${until}`;
}

export interface Decision {
	id: number;
	status: 'added' | 'declined';
	added: number;
	alreadyThere: number;
}

/**
 * A parent decides a request. Approving happens only from a 👍 the channel saw
 * (`onCardReaction`); saying no in chat goes through `declineRequest`.
 */
async function decide(
	by: { sender: string | null },
	id: number,
	approve: boolean,
	now: Date,
	/** The chat the decision came from when the agent will answer there itself. */
	answeredIn?: string
): Promise<Decision> {
	const row = await byId(id);
	if (!row) throw new RequestRefused('No such request.');
	const member = by.sender ? findMember(by.sender) : undefined;
	if (member?.role !== 'parent')
		throw new RequestRefused('Only a parent can decide calendar requests.');
	if (now.getTime() - row.createdAt.getTime() > EXPIRES_MS)
		throw new RequestRefused('That request is over a week old; ask again.');
	// Claim it, so two parents answering at once can't both decide.
	const claimed = await db
		.update(calendarRequest)
		.set({ status: 'deciding' })
		.where(and(eq(calendarRequest.id, id), eq(calendarRequest.status, 'pending')))
		.returning({ id: calendarRequest.id });
	if (!claimed.length) throw new RequestRefused(`That request was already ${row.status}.`);

	const events = JSON.parse(row.events) as NewEvent[];
	let added = 0;
	let alreadyThere = 0;
	try {
		if (approve) {
			for (const e of events) {
				const r = await insertEvent({
					id: eventId(e),
					summary: e.title,
					date: e.date,
					...(e.start ? { start: e.start, end: e.end } : {}),
					...(e.location ? { location: e.location } : {}),
					description: [e.notes, `Added by chota for ${row.requester}, approved by ${member.name}.`]
						.filter(Boolean)
						.join('\n\n'),
					...(e.repeat ? { rrule: rruleOf(e) } : {})
				});
				if (r === 'added') added++;
				else alreadyThere++;
			}
		}
	} catch (err) {
		// Back to pending: a 👍 after a fresh sign-in tries again (fixed ids keep it single).
		await db.update(calendarRequest).set({ status: 'pending' }).where(eq(calendarRequest.id, id));
		throw err;
	}
	const status = approve ? 'added' : 'declined';
	await db
		.update(calendarRequest)
		.set({
			status,
			decidedBy: member.name,
			decidedAt: now,
			result: JSON.stringify({ added, alreadyThere })
		})
		.where(eq(calendarRequest.id, row.id));
	log(
		SCOPE,
		`request ${row.id} ${status} by ${member.name}: ${added} added, ${alreadyThere} already there`
	);
	await tell(row, member.name, status, added, alreadyThere, answeredIn);
	return { id: row.id, status, added, alreadyThere };
}

/** A parent says no in chat. Saying yes in words isn't enough: a 👍 on the card adds. */
export function declineRequest(
	by: { sender: string | null; threadId: string },
	id: number,
	now = new Date()
): Promise<Decision> {
	return decide(by, id, false, now, by.threadId);
}

/** Whoever asked, and each card's chat, hear the answer, except a chat the agent answers itself. */
async function tell(
	row: Row,
	by: string,
	status: string,
	added: number,
	already: number,
	answeredIn?: string
) {
	if (!deliver) return;
	const events = JSON.parse(row.events) as NewEvent[];
	const what = events.length === 1 ? events[0].title : `${events.length} events`;
	const text =
		status === 'added'
			? `📅 ${by} said yes: added ${added ? what : 'nothing new'} to the family calendar${already ? ` (${already} already there)` : ''}.`
			: `📅 ${by} said no to adding ${what} this time.`;
	const chats = new Map<string, ChannelName>();
	if (row.requester !== by) chats.set(row.threadId, row.channel);
	for (const c of JSON.parse(row.cards) as Card[]) chats.set(c.threadId, c.channel);
	if (answeredIn) chats.delete(answeredIn);
	for (const [threadId, channel] of chats)
		await deliver(channel, threadId, text).catch((err) =>
			logErr(SCOPE, `couldn't send the answer to request ${row.id} to ${threadId}`, err)
		);
}

async function byId(id: number): Promise<Row | undefined> {
	return (await db.select().from(calendarRequest).where(eq(calendarRequest.id, id)))[0];
}

/** The request whose card this is; newest first, so a recent card is found fast. */
async function byCard(messageId: string): Promise<Row | undefined> {
	const rows = await db
		.select()
		.from(calendarRequest)
		.where(eq(calendarRequest.status, 'pending'))
		.orderBy(desc(calendarRequest.id))
		.limit(50);
	return rows.find((r) => (JSON.parse(r.cards) as Card[]).some((c) => c.messageId === messageId));
}

/** Pending requests, newest first: for a parent saying no in chat. */
export async function pendingRequests(): Promise<
	{ id: number; requester: string; events: string[]; createdAt: Date }[]
> {
	const rows = await db
		.select()
		.from(calendarRequest)
		.where(eq(calendarRequest.status, 'pending'))
		.orderBy(desc(calendarRequest.id))
		.limit(5);
	return rows.map((r) => ({
		id: r.id,
		requester: r.requester,
		events: (JSON.parse(r.events) as NewEvent[]).map(eventLine),
		createdAt: r.createdAt
	}));
}

/** A reaction on one of the bot's messages. Returns true when it decided a request. */
export async function onCardReaction(
	r: { sender: string | null; messageId: string; emoji: string },
	now = new Date()
): Promise<boolean> {
	const yes = /^(👍|✅)/u.test(r.emoji);
	const no = /^👎/u.test(r.emoji);
	if (!yes && !no) return false;
	const row = await byCard(r.messageId);
	if (!row) return false;
	try {
		await decide({ sender: r.sender }, row.id, yes, now);
		return true;
	} catch (err) {
		if (err instanceof RequestRefused) {
			log(SCOPE, `reaction on request ${row.id} by ${r.sender ?? '?'} refused: ${err.message}`);
			return false;
		}
		logErr(SCOPE, `deciding request ${row.id} failed`, err);
		if (deliver) {
			const card = (JSON.parse(row.cards) as Card[]).find((c) => c.messageId === r.messageId);
			if (card)
				await deliver(
					card.channel,
					card.threadId,
					`📅 Couldn't add them: ${(err as Error).message}`
				).catch(() => {});
		}
		return false;
	}
}
