import { beforeEach, describe, expect, it, vi } from 'vitest';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as schema from '#lib/server/db/schema.ts';
import type { CalendarEvent } from '#lib/server/tools/calendar.ts';

const sqlite = new Database(':memory:');
sqlite.exec(`CREATE TABLE calendar_request (
	id integer PRIMARY KEY AUTOINCREMENT NOT NULL, status text DEFAULT 'pending' NOT NULL,
	requester text NOT NULL, channel text NOT NULL, thread_id text NOT NULL, message_id text NOT NULL,
	events text NOT NULL, cards text DEFAULT '[]' NOT NULL, decided_by text, decided_at integer,
	result text, created_at integer NOT NULL);`);
const db = drizzle(sqlite, { schema });
vi.mock('#lib/server/db/index.ts', () => ({ db }));
vi.mock('#lib/server/log.ts', () => import('#lib/server/log.mock.ts'));

const FAMILY = [
	{ name: 'Parent1', role: 'parent', aliases: ['Mum'], whatsapp: '+61 400 000 001' },
	{ name: 'Parent2', role: 'parent', aliases: [], whatsapp: '61400000002' },
	{ name: 'Kid1', role: 'kid', aliases: [], whatsapp: '61400000003' }
];
vi.mock('#lib/server/config.ts', () => ({
	getFamily: () => FAMILY,
	findMember: (n: string) => FAMILY.find((f) => f.name.toLowerCase() === n.toLowerCase())
}));

let existing: CalendarEvent[] = [];
const added = new Set<string>();
const insertEvent = vi.fn(async (e: { id: string }) => {
	if (added.has(e.id)) return 'exists';
	added.add(e.id);
	return 'added';
});
vi.mock('#lib/server/tools/calendar.ts', () => ({
	getCalendarBetween: async () => existing,
	insertEvent: (e: { id: string }) => insertEvent(e)
}));

const {
	check,
	datesOf,
	declineRequest,
	eventId,
	onCardReaction,
	requestEvents,
	RequestRefused,
	rruleOf,
	setDeliver,
	validate
} = await import('./calendar-requests');

const now = new Date('2027-01-04T09:00:00+11:00'); // Mon 4 Jan 2027
let sent: { threadId: string; text: string; id: string }[] = [];
const ev = (summary: string, ymd: string, from: string, to: string, isAllDay = false) => ({
	id: summary,
	summary,
	start: new Date(`${ymd}T${from}:00+11:00`),
	end: new Date(`${ymd}T${to}:00+11:00`),
	isAllDay
});

beforeEach(() => {
	sqlite.exec('DELETE FROM calendar_request');
	existing = [];
	added.clear();
	insertEvent.mockClear();
	sent = [];
	setDeliver(async (_channel, threadId, text) => {
		const id = `bot${sent.length + 1}`;
		sent.push({ threadId, text, id });
		return id;
	});
});

const parentAsks = {
	sender: 'Parent1',
	channel: 'whatsapp' as const,
	threadId: 'wa:p1',
	messageId: 'm1'
};
const kidAsks = {
	sender: 'Kid1',
	channel: 'whatsapp' as const,
	threadId: 'wa:k1',
	messageId: 'k1'
};
const training = {
	title: 'Volleyball training',
	date: '2027-01-05',
	start: '16:00',
	end: '17:30',
	repeat: { days: ['Mon' as const, 'Thu' as const], until: '2027-01-21' }
};

describe('dates and checks', () => {
	it('starts a repeat on its first matching day and lists every date', () => {
		const [e] = validate([training], '2027-01-04');
		expect(e.date).toBe('2027-01-07');
		expect(datesOf(e)).toEqual([
			'2027-01-07',
			'2027-01-11',
			'2027-01-14',
			'2027-01-18',
			'2027-01-21'
		]);
		expect(rruleOf(e)).toBe('RRULE:FREQ=WEEKLY;BYDAY=MO,TH;UNTIL=20270121T125900Z');
	});

	it('gives a timed event an hour when it has no end, and refuses bad input', () => {
		expect(
			validate([{ title: 'Swim', date: '2027-01-09', start: '09:00' }], '2027-01-04')[0].end
		).toBe('10:00');
		const bad = (e: object) => () =>
			validate([{ title: 'X', date: '2027-01-09', ...e }], '2027-01-04');
		expect(bad({ date: '2027-02-30' })).toThrow(RequestRefused);
		expect(bad({ date: '2027-01-01' })).toThrow(/past/);
		expect(bad({ start: '10:00', end: '09:00' })).toThrow(/ends before/);
		expect(bad({ start: '9am' })).toThrow(/isn't a time/);
		expect(bad({ start: '23:30' })).toThrow(/needs an end/);
		expect(bad({ repeat: { days: ['Mon'], until: '2027-02-30' } })).toThrow(/repeat needs/);
	});

	it('finds events already there and ones that overlap, ignoring all-day ones', () => {
		const [e] = validate([training], '2027-01-04');
		const found = check(
			[e],
			[
				ev('Volleyball', '2027-01-11', '16:00', '17:30'),
				ev('Dentist', '2027-01-14', '17:00', '17:45'),
				ev('Piano', '2027-01-18', '17:30', '18:00'),
				ev('Bin night', '2027-01-21', '00:00', '23:59', true)
			]
		)[0];
		expect(found.already).toEqual(['2027-01-11']);
		expect(found.clashes).toEqual([{ date: '2027-01-14', title: 'Dentist', time: '5pm–5:45pm' }]);
	});

	it('ends an all-day repeat on a date, not a time', () => {
		const [e] = validate([{ ...training, start: undefined, end: undefined }], '2027-01-04');
		expect(rruleOf(e)).toBe('RRULE:FREQ=WEEKLY;BYDAY=MO,TH;UNTIL=20270121');
	});

	it('gives the same event the same id, a valid Google one', () => {
		const [a] = validate([training], '2027-01-04');
		const [b] = validate([{ ...training, title: ' volleyball  TRAINING ' }], '2027-01-04');
		expect(eventId(a)).toBe(eventId(b));
		expect(eventId(a)).toMatch(/^[a-v0-9]{5,1024}$/);
	});
});

const thumb = (sender: string, messageId: string, emoji = '👍', at = now) =>
	onCardReaction({ sender, messageId, emoji }, at);
const party = [{ title: 'Party', date: '2027-01-09', start: '14:00' }];
const P1 = 'wa:61400000001@s.whatsapp.net';
const P2 = 'wa:61400000002@s.whatsapp.net';

describe('requests and approvals', () => {
	it("sends a parent's card to their WhatsApp chat and adds on their 👍", async () => {
		existing = [ev('Dentist', '2027-01-14', '17:00', '17:45')];
		const r = await requestEvents([training], parentAsks, now);
		expect(r).toMatchObject({ sentTo: 'this chat', events: 1, clashes: 1 });
		expect(sent).toHaveLength(1);
		expect(sent[0].threadId).toBe('wa:p1');
		expect(sent[0].text).toContain('Add this to the family calendar?');
		expect(sent[0].text).toContain('overlaps Dentist (5pm–5:45pm)');
		expect(sent[0].text).toContain('👍 to add');

		expect(await thumb('Parent1', 'bot1', '👍🏽')).toBe(true);
		expect(insertEvent).toHaveBeenCalledTimes(1);
		expect(insertEvent.mock.calls[0][0]).toMatchObject({
			summary: 'Volleyball training',
			date: '2027-01-07',
			start: '16:00',
			end: '17:30',
			rrule: expect.stringContaining('BYDAY=MO,TH')
		});
		expect(sent.at(-1)!.text).toContain('Parent1 said yes');
	});

	it("sends a kid's request to both parents; the kid can't approve, a parent can", async () => {
		const r = await requestEvents(party, kidAsks, now);
		expect(r.sentTo).toBe("the parents' WhatsApp");
		expect(sent.map((s) => s.threadId)).toEqual([P1, P2]);
		expect(sent[0].text).toContain('Kid1 wants to add this');

		expect(await thumb('Kid1', 'bot1')).toBe(false);
		expect(insertEvent).not.toHaveBeenCalled();

		expect(await thumb('Parent2', 'bot2')).toBe(true);
		expect(insertEvent).toHaveBeenCalledTimes(1);
		const told = sent.slice(2).map((s) => s.threadId);
		expect(told.sort()).toEqual([P1, P2, 'wa:k1'].sort());
		expect(sent.find((s, i) => i > 1 && s.threadId === 'wa:k1')?.text).toContain(
			'Parent2 said yes: added Party'
		);
		// Decided once: a late 👍 on the other card does nothing.
		expect(await thumb('Parent1', 'bot1')).toBe(false);
		expect(insertEvent).toHaveBeenCalledTimes(1);
	});

	it("sends a Telegram parent's card to the parents' WhatsApp, where 👍 works", async () => {
		const r = await requestEvents(
			party,
			{ ...parentAsks, channel: 'telegram', threadId: 'tg:1' },
			now
		);
		expect(r.sentTo).toBe("the parents' WhatsApp");
		expect(sent.map((s) => s.threadId)).toEqual([P1, P2]);
	});

	it('takes a 👎 as no and adds nothing', async () => {
		await requestEvents(party, kidAsks, now);
		expect(await thumb('Parent1', 'bot1', '👎')).toBe(true);
		expect(insertEvent).not.toHaveBeenCalled();
		expect(sent.find((s) => s.threadId === 'wa:k1')?.text).toContain('said no');
	});

	it('ignores other emoji and reactions on messages that are not cards', async () => {
		await requestEvents(party, parentAsks, now);
		expect(await thumb('Parent1', 'bot1', '❤️')).toBe(false);
		expect(await thumb('Parent1', 'other')).toBe(false);
		expect(insertEvent).not.toHaveBeenCalled();
	});

	it('takes a no in chat, never a yes, and answers only the other chats', async () => {
		const { id } = await requestEvents(party, kidAsks, now);
		sent = [];
		await expect(declineRequest({ sender: 'Kid1', threadId: 'wa:k1' }, id, now)).rejects.toThrow(
			/Only a parent/
		);
		const d = await declineRequest({ sender: 'Parent1', threadId: P1 }, id, now);
		expect(d.status).toBe('declined');
		// The agent answers Parent1 itself; the kid and Parent2's card hear it.
		expect(sent.map((s) => s.threadId).sort()).toEqual([P2, 'wa:k1'].sort());
	});

	it('decides once when both parents answer at the same moment', async () => {
		await requestEvents(party, kidAsks, now);
		const results = await Promise.all([
			thumb('Parent1', 'bot1', '👍'),
			thumb('Parent2', 'bot2', '👎')
		]);
		expect(results.filter(Boolean)).toHaveLength(1);
		const row = sqlite.prepare('SELECT status FROM calendar_request').get() as { status: string };
		expect(['added', 'declined']).toContain(row.status);
	});

	it('puts a request back to pending when adding fails, so a later 👍 can retry', async () => {
		await requestEvents(party, parentAsks, now);
		insertEvent.mockRejectedValueOnce(new Error('needs sign-in'));
		expect(await thumb('Parent1', 'bot1')).toBe(false);
		expect(sent.at(-1)!.text).toContain("Couldn't add them: needs sign-in");
		expect(await thumb('Parent1', 'bot1')).toBe(true);
		expect(added.size).toBe(1);
	});

	it('adds a resent event once', async () => {
		for (const m of ['a', 'b']) {
			await requestEvents(party, { ...parentAsks, messageId: m }, now);
			await thumb('Parent1', sent.at(-1)!.id);
		}
		expect(insertEvent).toHaveBeenCalledTimes(2);
		expect(added.size).toBe(1);
		expect(sent.at(-1)!.text).toContain('1 already there');
	});

	it('lets a request lapse after a week', async () => {
		await requestEvents([{ title: 'Party', date: '2027-01-29' }], parentAsks, now);
		const later = new Date(now.getTime() + 8 * 24 * 60 * 60_000);
		expect(await thumb('Parent1', 'bot1', '👍', later)).toBe(false);
		expect(insertEvent).not.toHaveBeenCalled();
	});

	it('refuses someone outside the family', async () => {
		await expect(requestEvents(party, { ...parentAsks, sender: null }, now)).rejects.toThrow(
			/family members/
		);
	});
});
