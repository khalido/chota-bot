import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/server/log.ts', () => import('#lib/server/log.mock.ts'));
const { noticesForKid, parseSentralNotices } = await import('./sentral-notices.ts');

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
