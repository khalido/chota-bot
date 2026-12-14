import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/server/log.ts', () => import('#lib/server/log.mock.ts'));
const { noticesForKid, parseSentralNotices, withSheets } = await import('./sentral-notices.ts');

// The portal's shape: one entry per notice per day it runs. Invented headers.
const raw = [
	{
		id: 10,
		header: ' Art Club -  back next week ',
		publishDate: '02/12/2026',
		years: ['All Years']
	},
	{ id: 11, header: 'Ethics has concluded', publishDate: '03/12/2026', years: ['7', '8'] },
	{ id: 11, header: 'Ethics has concluded', publishDate: '02/12/2026', years: ['7', '8'] },
	{ id: 12, header: 'Swimming carnival', publishDate: '03/12/2026', years: ['All Years'] },
	{ id: 13, header: 'Year 9 trip', publishDate: '03/12/2026', years: ['9'] },
	{ id: 14, header: 'Staff only', publishDate: '03/12/2026', years: ['Staff'] },
	{ id: 15, header: '', publishDate: '03/12/2026', years: [] },
	{ id: 16, header: 'Bad date', publishDate: '2026-12-03', years: [] }
];

describe('parseSentralNotices', () => {
	const notices = parseSentralNotices(raw);

	it('makes one notice per id with every day it runs', () => {
		expect(notices.find((n) => n.id === 11)).toEqual({
			id: 11,
			title: 'Ethics has concluded',
			days: ['2026-12-02', '2026-12-03'],
			years: [7, 8]
		});
	});

	it('tidies the header and reads "All Years" as all', () => {
		expect(notices.find((n) => n.id === 10)).toMatchObject({
			title: 'Art Club - back next week',
			years: []
		});
	});

	it('leaves out an unknown years tag, a blank header and a bad date', () => {
		expect(notices.map((n) => n.id)).toEqual([10, 11, 12, 13]);
	});

	it('takes the list from inside an object too', () => {
		expect(parseSentralNotices({ data: raw })).toHaveLength(4);
	});

	it('throws when the reply has no list', () => {
		expect(() => parseSentralNotices({ error: 'nope' })).toThrow(/no list/);
	});
});

describe('noticesForKid', () => {
	const notices = parseSentralNotices(raw);

	it("gives a kid today's all-years notices and their year's, newest first", () => {
		expect(noticesForKid(notices, 7, '2026-12-03').map((n) => n.id)).toEqual([12, 11]);
		expect(noticesForKid(notices, 9, '2026-12-03').map((n) => n.id)).toEqual([13, 12]);
	});

	it('gives only all-years notices when the year is unknown', () => {
		expect(noticesForKid(notices, undefined, '2026-12-03').map((n) => n.id)).toEqual([12]);
	});

	it('drops notices not published that day', () => {
		expect(noticesForKid(notices, 7, '2026-12-02').map((n) => n.id)).toEqual([11, 10]);
	});
});

it('keeps the body as text, the sender and the attachment names', () => {
	const [n] = parseSentralNotices([
		{
			id: 1,
			header: 'Art Club',
			publishDate: '03/12/2026',
			years: [],
			body: '<p>Today at <b>lunch</b>&nbsp;in 1D</p>',
			sender: 'Ms Example',
			attachments: [{ attachment_id: 5, file_name: 'poster.png' }]
		}
	]);
	expect(n).toMatchObject({
		text: 'Today at lunch in 1D',
		sender: 'Ms Example',
		files: ['poster.png']
	});
});

describe('withSheets', () => {
	const n = (days: string[], sheet?: string) => ({
		id: 1,
		title: 'A',
		days,
		years: [],
		...(sheet ? { sheet } : {})
	});
	const at = (iso: string) => new Date(`${iso}:00+11:00`);
	const sheet = (days: string[], saved: ReturnType<typeof n>[], now: Date) =>
		withSheets([n(days)], saved, now)[0].sheet;

	it('puts a new notice on the next sheet still to print', () => {
		expect(sheet(['2026-12-08'], [], at('2026-12-08T06:30'))).toBe('2026-12-08');
		expect(sheet(['2026-12-08'], [], at('2026-12-08T08:30'))).toBe('2026-12-09');
		expect(sheet(['2026-12-11'], [], at('2026-12-11T17:30'))).toBe('2026-12-14'); // Fri to Mon
	});

	it('waits for a notice dated later', () => {
		expect(sheet(['2026-12-10'], [], at('2026-12-07T17:30'))).toBe('2026-12-10');
	});

	it('keeps the sheet it was given, and dates an older save from its first day', () => {
		const days = ['2026-12-07', '2026-12-08'];
		const now = at('2026-12-09T06:30');
		expect(sheet(days, [n(days, '2026-12-07')], now)).toBe('2026-12-07');
		expect(sheet(days, [n(days)], now)).toBe('2026-12-08');
	});
});
