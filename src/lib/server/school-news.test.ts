import { mkdtemp, mkdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { SentralEvent } from './tools/sentral-calendar.ts';
import type { SentralNotice } from './tools/sentral-notices.ts';

vi.mock('#lib/server/log.ts', () => import('#lib/server/log.mock.ts'));
const { calmTitle, judgeSchoolItems, pickSchoolNews, withoutStudentNames } =
	await import('./school-news.ts');

const notice = (id: number, title: string, over: Partial<SentralNotice> = {}): SentralNotice => ({
	id,
	title,
	days: ['2026-12-08'],
	years: [],
	sheet: '2026-12-08',
	...over
});
const event = (id: number, title: string, from: string, time?: string): SentralEvent => ({
	id,
	title,
	from,
	to: from,
	...(time ? { time } : {})
});
const p = (value: number) => ({ p: value, hash: 'h', model: 'm' });
const kid = { kid: 'Kid1', year: 9, day: '2026-12-08' }; // a Tuesday

describe('pickSchoolNews notices', () => {
	const pick = (notices: SentralNotice[], verdicts = {}, who = kid) =>
		pickSchoolNews({ notices, events: [], verdicts }, who).map((i) => i.title);

	it('prints a worthwhile notice on its sheet day only', () => {
		const n = [notice(1, 'Sport preferences open', { days: ['2026-12-08', '2026-12-09'] })];
		const v = { 'notice:1': p(0.9) };
		expect(pick(n, v)).toEqual(['Sport preferences open']);
		expect(pick(n, v, { ...kid, day: '2026-12-09' })).toEqual([]);
	});

	it('leaves out a low score, an unjudged notice and another year', () => {
		const n = [notice(1, 'Chess Club'), notice(2, 'Not judged'), notice(3, 'Y7', { years: [7] })];
		expect(pick(n, { 'notice:1': p(0.1), 'notice:3': p(0.9) })).toEqual([]);
	});

	it('drops a "today" notice once its day has passed', () => {
		const late = notice(1, 'AUDITIONS TODAY', { days: ['2026-12-07'] });
		const onTime = notice(2, 'Photos today', { days: ['2026-12-08'] });
		expect(pick([late, onTime], { 'notice:1': p(0.9), 'notice:2': p(0.9) })).toEqual([
			'Photos today'
		]);
	});

	it('keeps a notice that says "from today" the day after', () => {
		const n = notice(1, 'Sport forms due Friday', {
			days: ['2026-12-07'],
			text: 'Forms are available from today.'
		});
		expect(pick([n], { 'notice:1': p(0.9) })).toEqual(['Sport forms due Friday']);
	});

	it('prints a notice that names the kid first, whatever its score', () => {
		const n = [
			notice(1, 'Talent show sign up'),
			notice(2, 'Kite group', { text: 'Meet at 2pm: Other B., Kid1 O. and Third S.' }),
			notice(3, 'Kid10 is not Kid1x')
		];
		expect(pick(n, { 'notice:1': p(0.9), 'notice:2': p(0.1), 'notice:3': p(0.1) })).toEqual([
			'Kite group (names Kid1)',
			'Talent show sign up'
		]);
	});

	it('reads "tomorrow" as today on the day after, and drops it later', () => {
		const n = (day: string) => notice(1, 'Photos TOMORROW', { days: [day] });
		expect(pick([n('2026-12-07')], { 'notice:1': p(0.9) })).toEqual(['Photos today']);
		expect(pick([n('2026-12-06')], { 'notice:1': p(0.9) })).toEqual([]);
	});

	it('puts a notice naming the kid above the events, and the best notice first', () => {
		const items = pickSchoolNews(
			{
				notices: [notice(1, 'Good'), notice(2, 'Better'), notice(3, 'List', { text: 'Kid1 O.' })],
				events: [event(1, 'Year 9 Camp', kid.day)],
				verdicts: { 'notice:1': p(0.6), 'notice:2': p(0.7) }
			},
			kid
		);
		expect(items.map((i) => i.title)).toEqual([
			'List (names Kid1)',
			'Year 9 Camp',
			'Better',
			'Good'
		]);
	});
});

describe('pickSchoolNews events', () => {
	const pick = (events: SentralEvent[], verdicts = {}, day = kid.day) =>
		pickSchoolNews({ notices: [], events, verdicts }, { ...kid, day });

	it('prints an event the school day before and on the day, Friday standing before Monday', () => {
		const e = [event(1, 'YEAR 7 - 9 CEREMONY', '2026-12-14', '09:30')];
		expect(pick(e, {}, '2026-12-10')).toEqual([]);
		expect(pick(e, {}, '2026-12-11')).toEqual([
			{ title: 'Year 7 - 9 ceremony', when: 'Mon 9:30am', date: '2026-12-14' }
		]);
		expect(pick(e, {}, '2026-12-14')[0].when).toBe('9:30am');
		expect(pick(e, {}, '2026-12-15')).toEqual([]);
	});

	it("keeps an unjudged event naming the kid's year, but not one naming none or another", () => {
		const e = [
			event(1, 'Year 9 Camp', kid.day),
			event(2, 'Fishing', kid.day),
			event(3, 'Yr 8 Gym', kid.day),
			event(4, 'Orientation Year 7 2027', kid.day),
			event(5, 'Year 6 Taster', kid.day)
		];
		const high = { 'event:3': p(0.9), 'event:4': p(0.9), 'event:5': p(0.9) };
		expect(pick(e, high).map((i) => i.title)).toEqual(['Year 9 Camp']);
	});

	it('trusts a low score even when the year matches (a band playing at a ceremony)', () => {
		expect(pick([event(1, 'Band: Year 7-9 Ceremony', kid.day)], { 'event:1': p(0.26) })).toEqual(
			[]
		);
	});

	it('folds two entries for one thing, keeping the one with a time', () => {
		const e = [
			event(1, 'ZOO TRIP TENTATIVE DATE', kid.day),
			event(2, 'Zoo Trip Term 4 2026', kid.day, '09:30'),
			event(3, 'Year 9 Camp', kid.day),
			event(4, 'Year 9 Vaccinations', kid.day)
		];
		const v = { 'event:1': p(0.9), 'event:2': p(0.9) };
		expect(pick(e, v).map((i) => `${i.when} ${i.title}`)).toEqual([
			'9:30am Zoo Trip Term 4 2026',
			'today Year 9 Camp',
			'today Year 9 Vaccinations'
		]);
	});
});

describe('calmTitle', () => {
	it.each([
		['2027 NSW CHESS FINALS', '2027 NSW chess finals'],
		['? Kite Flying - TODAY (Period 5) ?', 'Kite Flying - TODAY (Period 5)'],
		['FINAL SIGN UP BY FRIDAY', 'Final sign up by Friday'],
		['YEAR 7 - 9 CEREMONY Start 9.30am only.', 'Year 7 - 9 ceremony Start 9.30am only'],
		['Students only.', 'Students only'],
		['ABC Film Contest entries are open', 'ABC Film Contest entries are open'],
		['Is it on?', 'Is it on?']
	])('%s', (from, to) => expect(calmTitle(from)).toBe(to));
});

it.each([
	[
		'See Ms Example: Ana B., Zoë O. and Jo-Ann S.',
		'See Ms Example: [student], [student] and [student]'
	],
	['Ana B, Mary Jane S. and Tom\nC.D.', '[student], [student] and [student]'],
	['ANA B. and ZOË O, please', '[student] and [student], please'],
	['Room B, Period A', 'Room B, Period A'],
	['WEEK B. BRING PE GEAR', 'WEEK B. BRING PE GEAR'],
	['Meet in the Hall at 2pm. Bring Lunch', 'Meet in the Hall at 2pm. Bring Lunch']
])('takes listed students out: %s', (from, to) => expect(withoutStudentNames(from)).toBe(to));

describe('judgeSchoolItems', () => {
	const now = new Date('2026-12-07T19:30:00Z'); // Tue 8 Dec 06:30 in Sydney
	let dir: string;
	const save = (name: string, data: unknown) =>
		writeFile(join(dir, 'data', 'sentral', name), JSON.stringify(data));
	const verdicts = async () =>
		JSON.parse(await readFile(join(dir, 'data', 'sentral', 'verdicts.json'), 'utf8'));

	beforeEach(async () => {
		dir = await mkdtemp(join(tmpdir(), 'school-news-'));
		await mkdir(join(dir, 'data', 'sentral'), { recursive: true });
		vi.spyOn(process, 'cwd').mockReturnValue(dir);
		await save('notices.json', {
			asOf: '',
			notices: [notice(1, 'New', { text: 'for Ana B.' }), notice(2, 'Old', { sheet: '2026-12-07' })]
		});
		await save('calendar.json', {
			asOf: '',
			events: [event(1, 'Camp', '2026-12-09'), event(2, 'Far off', '2027-02-01')]
		});
	});
	afterEach(() => vi.restoreAllMocks());

	it('asks once per current item, without student names, and not again', async () => {
		const decide = vi.fn().mockResolvedValue({ probabilities: { worth: 0.8 }, model: 'jev' });
		expect(await judgeSchoolItems({ now, decide })).toEqual({ judged: 2, failed: 0 });
		expect(decide.mock.calls[0][2]).toMatchObject({ title: 'New', text: 'for [student]' });
		expect(Object.keys(await verdicts())).toEqual(['notice:1', 'event:1']);
		expect(await judgeSchoolItems({ now, decide })).toEqual({ judged: 0, failed: 0 });
		expect(decide).toHaveBeenCalledTimes(2);
	});

	it('asks again when the school edits the text', async () => {
		const decide = vi.fn().mockResolvedValue({ probabilities: { worth: 0.8 }, model: 'jev' });
		await judgeSchoolItems({ now, decide });
		await save('notices.json', { asOf: '', notices: [notice(1, 'New', { text: 'Moved' })] });
		expect(await judgeSchoolItems({ now, decide })).toEqual({ judged: 1, failed: 0 });
	});

	it('keeps what worked when one fails, and throws only when Jev looks down', async () => {
		const decide = vi
			.fn()
			.mockRejectedValueOnce(new Error('down'))
			.mockResolvedValue({ probabilities: { worth: 0.8 }, model: 'jev' });
		expect(await judgeSchoolItems({ now, decide })).toEqual({ judged: 1, failed: 1 });
		expect(Object.keys(await verdicts())).toEqual(['event:1']);
		const down = vi.fn().mockRejectedValue(new Error('down'));
		expect(await judgeSchoolItems({ now, decide: down })).toEqual({ judged: 0, failed: 1 });
		await save('notices.json', { asOf: '', notices: [1, 2, 3, 4].map((i) => notice(i, `N${i}`)) });
		await expect(judgeSchoolItems({ now, decide: down })).rejects.toThrow(/not answering/);
		expect(down).toHaveBeenCalledTimes(4);
		expect(Object.keys(await verdicts())).toEqual(['event:1']);
	});

	it('starts again from a verdicts file cut short', async () => {
		await writeFile(join(dir, 'data', 'sentral', 'verdicts.json'), '{"notice:1":');
		const decide = vi.fn().mockResolvedValue({ probabilities: { worth: 0.8 }, model: 'jev' });
		expect(await judgeSchoolItems({ now, decide })).toEqual({ judged: 2, failed: 0 });
	});
});
