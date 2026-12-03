import { describe, expect, it, vi } from 'vitest';
import { Screen, type Block } from '../../../../cast/src/protocol/schema.ts';
import type { Puzzle } from '#lib/server/puzzles.ts';
import type { SentralNotice } from '#lib/server/tools/sentral-notices.ts';

vi.mock('#lib/server/log.ts', () => import('#lib/server/log.mock.ts'));

const {
	brightnessAt,
	buildScreens,
	busBanner,
	dayEvents,
	defaultScreen,
	peopleColours,
	revealAt,
	tickerBlock,
	PUZZLE_CHARS
} = await import('./screens');
const { chatScreen } = await import('#lib/server/agent/tools/tv.ts');

// 07:30 on Tue 17 Nov 2026 in Sydney.
const now = new Date('2026-11-16T20:30:00Z');
const at = (iso: string) => new Date(iso);
const dep = (route: string, iso: string, realtime = true, cancelled = false, lateMins = 0) => ({
	route,
	destination: 'City',
	dueMins: 0,
	realtime,
	cancelled,
	scheduledAt: new Date(at(iso).getTime() - lateMins * 60_000),
	estimatedAt: at(iso)
});

const data = {
	trips: [
		{
			kids: ['Kid1', 'Kid2'],
			trip: { label: 'school', stop: '1', routes: ['501', 'M50'] },
			departures: [
				dep('501', '2026-11-16T20:20:00Z'),
				dep('501', '2026-11-16T20:41:00Z'),
				dep('M50', '2026-11-16T20:45:00Z', false, true)
			]
		}
	],
	weather: {
		tempC: 18.4,
		feelsLikeC: 17.6,
		condition: 'Partly cloudy',
		humidityPct: 60,
		windKmh: 10,
		uvIndex: 3,
		hourly: [
			{
				at: at('2026-11-16T20:00:00Z'),
				tempC: 18,
				condition: 'Cloudy',
				rainPct: 0,
				rainMm: 0,
				windKmh: 8
			},
			{
				at: at('2026-11-16T21:00:00Z'),
				tempC: 19,
				condition: 'Cloudy',
				rainPct: 10,
				rainMm: 0,
				windKmh: 9
			}
		]
	},
	evening: false,
	day: '2026-11-17',
	headline: 'Mild, dry morning',
	wear: 'Umbrella and a jumper',
	rain: { text: 'Rain 2-4pm', wet: true },
	// No kids here, so these tests see Today first; the morning tests add one.
	kids: [] as string[],
	events: [
		{
			id: 'a',
			summary: 'Swim k1',
			start: at('2026-11-17T05:00:00Z'),
			end: at('2026-11-17T06:00:00Z'),
			isAllDay: false,
			location: 'Pool'
		},
		{
			id: 'b',
			summary: 'School concert',
			start: at('2026-11-16T13:00:00Z'),
			end: at('2026-11-17T13:00:00Z'),
			isAllDay: true
		},
		{
			id: 'c',
			summary: 'Dentist',
			start: at('2026-11-18T23:00:00Z'),
			end: at('2026-11-18T23:30:00Z'),
			isAllDay: false
		}
	],
	chores: [{ person: 'Kid1', chores: ['Dishes', 'Bins'] }],
	school: [
		{
			kid: 'Kid1',
			periods: [
				{
					start: at('2026-11-16T21:50:00Z'),
					end: at('2026-11-16T22:50:00Z'),
					summary: 'Maths',
					subject: 'Maths'
				},
				{
					start: at('2026-11-17T03:10:00Z'),
					end: at('2026-11-17T04:10:00Z'),
					summary: 'Sport',
					subject: 'Sport'
				}
			]
		}
	],
	schoolEvents: [
		{
			kid: 'Kid1',
			events: [{ id: 7, title: 'Year 9 Camp', from: '2026-12-09', to: '2026-12-11' }]
		}
	],
	schoolWeek: { term: 4, week: 6 },
	family: [{ name: 'Kid1', role: 'kid' as const, aliases: ['k1'] }],
	quote: { kind: 'tv', quote: 'Wackadoo!', speaker: 'Bandit', title: 'Bluey' },
	home: {
		summary: 'The AC is off. Nothing playing.',
		windows: { advice: 'open' as const, why: 'cooler outside', insideC: 23.46, outsideC: 18 }
	},
	notes: [] as { title: string; headline?: string; line: string }[],
	puzzle: null as Puzzle | null,
	schoolNotices: [] as { kid: string; notices: SentralNotice[] }[]
};

describe('buildScreens', () => {
	const screens = buildScreens(data, now);

	it('makes Today, Week and Home, each one the receiver accepts', () => {
		expect(screens.map((s) => s.id)).toEqual(['today', 'week', 'home']);
		for (const s of screens) expect(Screen.safeParse(s).error).toBeUndefined();
	});

	it("leads Today with today's events, then clock, weather, buses, school and chores", () => {
		const today = screens[0].blocks!;
		expect(today.map((b) => b.type)).toEqual([
			'calendar-day',
			'clock',
			'weather',
			'bus',
			'list',
			'list'
		]);
		const cal = today[0] as Extract<(typeof today)[number], { type: 'calendar-day' }>;
		expect(cal.events.map((e) => e.title)).toEqual(['School concert', 'Swim k1']);
		expect(cal.events[1].who).toBe('Kid1');
		expect(cal.events[0].start).toBeUndefined(); // all-day first, no time
	});

	it("shows the day's quote in school's cell when there's no school", () => {
		const out = buildScreens({ ...data, school: [], schoolEvents: [] }, now)[0].blocks!;
		expect(out.at(-1)).toMatchObject({ title: 'Quote', text: '“Wackadoo!”\n\n— Bandit, *Bluey*' });
	});

	it("gives each kid the day's hours and sports nudge, then school events coming up", () => {
		expect(screens[0].blocks![5]).toEqual({
			type: 'list',
			title: 'School · T4 Wk6',
			items: [
				{ id: 'school:Kid1', text: '8:50am-3:10pm · Take sports stuff!', meta: 'Kid1' },
				{ id: 'school-event:7:Kid1', text: 'Wed, 9 Dec (3 days) · Year 9 Camp', meta: 'Kid1' }
			]
		});
	});

	it("shows tomorrow's events under Tomorrow in the evening", () => {
		const cal = buildScreens({ ...data, evening: true, day: '2026-11-18' }, now)[0].blocks![0];
		expect(cal).toMatchObject({ title: 'Tomorrow', events: [] });
		const thu = buildScreens({ ...data, evening: true, day: '2026-11-19' }, now)[0].blocks![0];
		expect(thu).toMatchObject({ title: 'Tomorrow', events: [{ title: 'Dentist' }] });
	});

	it('keeps the hero to six timed events, dropping finished ones first', () => {
		const hour = (h: number) => ({
			id: `e${h}`,
			summary: `Event ${h}`,
			start: at(`2026-11-17T${String(h - 11).padStart(2, '0')}:00:00Z`),
			end: at(`2026-11-17T${String(h - 11).padStart(2, '0')}:30:00Z`),
			isAllDay: false
		});
		const events = [13, 14, 15, 16, 17, 18, 19, 20, 21].map(hour); // Sydney hours, 1pm–9pm
		const at4pm = new Date('2026-11-17T05:45:00Z'); // 16:45 Sydney: 1, 2, 3 and 4pm are over
		expect(dayEvents({ events, day: '2026-11-17' }, at4pm).map((e) => e.id)).toEqual([
			'e16',
			'e17',
			'e18',
			'e19',
			'e20',
			'e21'
		]);
	});

	it('shows only buses still to come, one row per route', () => {
		const bus = screens[0].blocks!.find((b) => b.type === 'bus')!;
		expect(bus).toMatchObject({
			routes: [
				{
					route: '501',
					to: 'school · Kid1, Kid2',
					departures: [{ at: '2026-11-16T20:41:00.000Z' }]
				},
				{ route: 'M50', departures: [{ cancelled: true, realtime: false }] }
			]
		});
	});

	it('shows the next seven Sydney days in one week block, empty days included', () => {
		const block = screens[1].blocks![0] as Extract<Block, { type: 'week' }>;
		expect(block.days.map((d) => d.date)).toEqual([
			'2026-11-17',
			'2026-11-18',
			'2026-11-19',
			'2026-11-20',
			'2026-11-21',
			'2026-11-22',
			'2026-11-23'
		]);
		expect(block.days.map((d) => d.events.length)).toEqual([2, 0, 1, 0, 0, 0, 0]);
	});

	it('leaves Home out when the house is not connected, and adds a chat screen last', () => {
		const chat = chatScreen({ title: 'Shopping', items: [{ text: 'Milk' }] });
		const out = buildScreens(
			{ ...data, home: null, chores: [], trips: [], quote: null, school: [], schoolEvents: [] },
			now,
			[chat]
		);
		expect(out.map((s) => s.id)).toEqual(['today', 'week', 'chat']);
		expect(out[0].blocks!.map((b) => b.type)).toEqual(['calendar-day', 'clock', 'weather']);
		for (const s of out) expect(Screen.safeParse(s).error).toBeUndefined();
	});

	it('moves a long note under a photo into its own block, so the receiver takes it', () => {
		const long = chatScreen({
			title: 'Photo',
			image: 'https://example.com/a.jpg',
			text: 'x'.repeat(400)
		});
		expect(long.blocks!.map((b) => b.type)).toEqual(['image', 'text']);
		expect(Screen.safeParse(long).error).toBeUndefined();
		const short = chatScreen({
			title: 'Photo',
			image: 'https://example.com/a.jpg',
			text: 'Beach day'
		});
		expect(short.blocks).toMatchObject([{ type: 'image', caption: 'Beach day' }]);
	});

	it("shortens a recurring event's long Google id so the receiver takes it", () => {
		const long = { ...data.events[0], id: '_60q30c1g'.repeat(20) + '_20261118T043000Z' };
		const out = buildScreens({ ...data, events: [long] }, now)[0];
		const id = (out.blocks![0] as Extract<Block, { type: 'calendar-day' }>).events[0].id!;
		expect(id).toHaveLength(40);
		expect(Screen.safeParse(out).error).toBeUndefined();
	});

	it('brightens the board for the morning and dims it at night (Sydney hours)', () => {
		const at = (h: number) => new Date(Date.UTC(2026, 10, 17, h - 11)); // AEDT is UTC+11
		expect([5, 6, 9, 10, 20, 21].map((h) => brightnessAt(at(h)))).toEqual([
			'dim',
			'bright',
			'bright',
			'normal',
			'normal',
			'dim'
		]);
	});

	it("shows a school event as Now, with its last day, once it's started", () => {
		const camp = { id: 7, title: 'Year 9 Camp', from: '2026-11-16', to: '2026-11-18' };
		const out = buildScreens(
			{ ...data, school: [], schoolEvents: [{ kid: 'Kid1', events: [camp] }] },
			now
		)[0].blocks!;
		expect(out.at(-1)).toMatchObject({ items: [{ text: 'Now, to Wed, 18 Nov · Year 9 Camp' }] });
	});

	it('takes a school event with the longest title the calendar keeps', () => {
		const long = { id: 8, title: 'x'.repeat(80), from: '2026-11-20', to: '2026-11-20' };
		const out = buildScreens({ ...data, schoolEvents: [{ kid: 'Kid1', events: [long] }] }, now);
		for (const s of out) expect(Screen.safeParse(s).error).toBeUndefined();
	});

	describe('morning', () => {
		const kid = { ...data, kids: ['Kid1', 'Kid2'] };
		const [morning] = buildScreens(kid, now);

		it('leads by day with a strip and one two-wide column per kid, which the receiver accepts', () => {
			expect(morning.id).toBe('morning');
			expect(morning.blocks!.map((b) => b.type)).toEqual([
				'clock',
				'leave',
				'weather',
				'text',
				'person',
				'person'
			]);
			expect(morning.blocks!.filter((b) => b.type === 'person').map((b) => b.span)).toEqual([2, 2]);
			expect(Screen.safeParse(morning).error).toBeUndefined();
		});

		it("fills a kid's column with school hours, nudge, school dates, their events and chores", () => {
			expect(morning.blocks![4]).toEqual({
				type: 'person',
				span: 2,
				name: 'Kid1',
				hours: {
					start: '2026-11-16T21:50:00.000Z',
					end: '2026-11-17T04:10:00.000Z',
					label: 'School'
				},
				nudge: 'Take sports stuff!',
				dates: [{ date: '2026-12-09', title: 'Year 9 Camp' }],
				events: [expect.objectContaining({ title: 'Swim k1', who: 'Kid1' })],
				chores: [{ text: 'Dishes' }, { text: 'Bins' }]
			});
			expect(morning.blocks![5]).toEqual({ type: 'person', span: 2, name: 'Kid2' });
		});

		it('counts down to the next bus that is still coming, and says what to wear', () => {
			expect(morning.blocks![1]).toMatchObject({
				type: 'leave',
				at: '2026-11-16T20:41:00.000Z',
				label: 'School bus',
				note: '501 at 7:41am'
			});
			expect(morning.blocks![2]).toMatchObject({
				now: { wear: 'Umbrella and a jumper', rain: { text: 'Rain 2-4pm', wet: true } }
			});
		});

		it('adds no late note or next bus when the bus is on time and the one after is cancelled', () => {
			const leave = morning.blocks![1];
			expect(leave).toMatchObject({ from: '2026-11-16T20:11:00.000Z' });
			expect(leave).not.toHaveProperty('late');
			expect(leave).not.toHaveProperty('next');
		});

		describe('leave, not bus', () => {
			const trip = (walkMins?: number) => ({
				kids: ['Kid1'],
				trip: { label: 'school', stop: '1', routes: ['M30'], walkMins },
				departures: [
					dep('M30', '2026-11-16T20:52:00Z', true, false, 3),
					dep('M30', '2026-11-16T21:07:00Z')
				]
			});
			const leaveOf = (trips: (typeof data)['trips']) =>
				buildScreens({ ...kid, trips }, now)[0].blocks![1];

			it('counts to when to walk out, says the bus is late, and names the next one', () => {
				expect(leaveOf([trip(6)])).toEqual({
					type: 'leave',
					at: '2026-11-16T20:46:00.000Z',
					label: 'School bus',
					note: 'M30 at 7:52am · 6 min walk',
					from: '2026-11-16T20:16:00.000Z',
					late: 3,
					next: { at: '2026-11-16T21:07:00.000Z', note: 'M30' }
				});
			});

			it('counts to the bus itself when no walk is set', () => {
				expect(leaveOf([trip()])).toMatchObject({
					at: '2026-11-16T20:52:00.000Z',
					note: 'M30 at 7:52am'
				});
			});

			it('keeps a passed leave time 5 minutes for "Leave now", then moves to the next bus', () => {
				// The 7:52 needs leaving at 7:46.
				const at747 = buildScreens({ ...kid, trips: [trip(6)] }, at('2026-11-16T20:47:00Z'))[0];
				expect(at747.blocks![1]).toMatchObject({ at: '2026-11-16T20:46:00.000Z' });
				const at752 = buildScreens({ ...kid, trips: [trip(6)] }, at('2026-11-16T20:52:00Z'))[0];
				expect(at752.blocks![1]).toMatchObject({ at: '2026-11-16T21:01:00.000Z' });
			});

			const allAtSchool = ['Kid1', 'Kid2', 'Kid3'].map((k) => ({
				kid: k,
				periods: data.school[0].periods
			}));
			const kidLeaves = (trips: (typeof data)['trips'], at = now) =>
				buildScreens({ ...data, kids: ['Kid1', 'Kid2', 'Kid3'], school: allAtSchool, trips }, at)[0]
					.blocks!.filter((b) => b.type === 'person')
					.map((p) => p.leave);

			it('leaves the header to school hours when the trip has no walk set', () => {
				expect(kidLeaves([trip()])).toEqual([undefined, undefined, undefined]);
			});

			it('gives no leave time once school has started (8:50)', () => {
				const late = {
					...trip(6),
					departures: [dep('M30', '2026-11-16T22:00:00Z')] // 9:00
				};
				expect(kidLeaves([late])).toEqual([undefined, undefined, undefined]);
			});

			it("gives each kid their own bus's leave time, and none to a kid without one", () => {
				const three = buildScreens(
					{
						...data,
						kids: ['Kid1', 'Kid2', 'Kid3'],
						school: allAtSchool,
						trips: [
							trip(6),
							{
								kids: ['Kid2'],
								trip: { label: 'school', stop: '2', routes: ['501'], walkMins: 6 },
								departures: [dep('501', '2026-11-16T21:10:00Z')]
							}
						]
					},
					now
				)[0];
				const people = three.blocks!.filter((b) => b.type === 'person');
				expect(people.map((p) => p.leave)).toEqual([
					{ at: '2026-11-16T20:46:00.000Z', late: 3 },
					{ at: '2026-11-16T21:04:00.000Z' },
					undefined
				]);
				expect(Screen.safeParse(three).error).toBeUndefined();
			});
		});

		it("puts the day's note above each kid's nudge, keeping the nudge", () => {
			const notes = [{ title: 'COUSIN DAY', headline: 'Did you call Cousin1?!', line: 'Go on.' }];
			const [m] = buildScreens({ ...kid, notes }, now);
			const people = m.blocks!.filter((b) => b.type === 'person');
			expect(people.map((p) => p.note)).toEqual([
				{ title: 'COUSIN DAY', text: 'Did you call Cousin1?! Go on.' },
				{ title: 'COUSIN DAY', text: 'Did you call Cousin1?! Go on.' }
			]);
			expect(people[0].nudge).toBe('Take sports stuff!');
		});

		describe('puzzle', () => {
			const puzzle: Puzzle = {
				question: 'What has keys but opens no locks?',
				answer: 'A piano. Its keys play notes, they unlock nothing.',
				category: 'riddle',
				rating: 'kids',
				source: 'test'
			};
			const withTarget = [
				{
					...data.trips[0],
					trip: { ...data.trips[0].trip, targetTime: '07:52', walkMins: 6 }
				}
			];

			it('runs along the bottom, its first sentence shown a minute before the first planned leave', () => {
				const [m] = buildScreens({ ...kid, trips: withTarget, puzzle }, now);
				expect(m.rows).toEqual([5, 8, 1.8]);
				expect(m.blocks!.at(-1)).toEqual({
					type: 'text',
					span: 4,
					title: 'Puzzle',
					text: 'What has keys but opens no locks?',
					reveal: { at: '2026-11-16T20:45:00.000Z', text: 'A piano.' }
				});
				expect(Screen.safeParse(m).error).toBeUndefined();
			});

			it('shows the answer at 7:59 when no trip has a target time', () => {
				expect(revealAt([], '2026-11-17').toISOString()).toBe('2026-11-16T20:59:00.000Z');
			});

			it("leaves the row off when the question won't fit, or there is none", () => {
				const long = { ...puzzle, question: 'x'.repeat(PUZZLE_CHARS + 1) };
				expect(buildScreens({ ...kid, puzzle: long }, now)[0].rows).toEqual([5, 8]);
				expect(morning.rows).toEqual([5, 8]);
			});
		});

		describe('notices ticker', () => {
			const notice = (id: number, title: string, years: number[] = []): SentralNotice => ({
				id,
				title,
				days: ['2026-11-17'],
				years
			});
			const art = notice(5, 'Art Club - back next week');
			const camp = notice(9, 'Year 9 camp forms due', [9]);
			const choir = notice(7, 'Choir in the hall', [7]);
			const schoolNotices = [
				{ kid: 'Kid1', notices: [camp, art] },
				{ kid: 'Kid2', notices: [choir, art] }
			];

			it('merges the kids’ notices newest first, once each, tagging who they’re for or All', () => {
				expect(tickerBlock({ schoolNotices, kids: ['Kid1', 'Kid2'] }, 4)).toEqual({
					type: 'text',
					span: 4,
					title: 'Notices',
					text: '',
					ticker: [
						{ text: 'Year 9 camp forms due', who: ['Kid1'] },
						{ text: 'Choir in the hall', who: ['Kid2'] },
						{ text: 'Art Club - back next week' }
					]
				});
			});

			it('tags a notice for only some of the kids with each of them, not All', () => {
				const three = tickerBlock({ schoolNotices, kids: ['Kid1', 'Kid2', 'Kid3'] }, 3);
				expect(three?.type === 'text' && three.ticker?.at(-1)).toEqual({
					text: 'Art Club - back next week',
					who: ['Kid1', 'Kid2']
				});
			});

			it('runs along the bottom under the puzzle, and is left off with no notices', () => {
				const puzzle = {
					question: 'Q?',
					answer: 'A.',
					category: 'x',
					rating: 'kids',
					source: 'x'
				} as const;
				const [m] = buildScreens({ ...kid, schoolNotices, puzzle }, now);
				expect(m.rows).toEqual([5, 8, 1.8, 1.4]);
				expect(m.blocks!.at(-1)).toMatchObject({ title: 'Notices', span: 4 });
				expect(Screen.safeParse(m).error).toBeUndefined();
				expect(buildScreens({ ...kid, schoolNotices }, now)[0].rows).toEqual([5, 8, 1.4]);
				expect(
					tickerBlock({ schoolNotices: [{ kid: 'Kid1', notices: [] }], kids: ['Kid1'] }, 4)
				).toBeNull();
			});
		});

		describe('bus banner', () => {
			// School starts 9:00 Sydney.
			const school = [
				{
					kid: 'Kid1',
					periods: [{ start: at('2026-11-16T22:00:00Z'), end: at('2026-11-17T04:00:00Z') }]
				}
			] as Parameters<typeof busBanner>[0]['school'];
			const tripWith = (...departures: ReturnType<typeof dep>[]) => [
				{ kids: ['Kid1'], trip: { label: 'school', stop: '1', routes: ['M30'] }, departures }
			];

			it('says when the next bus is cancelled, and which one to take instead', () => {
				const trips = tripWith(
					dep('M30', '2026-11-16T20:40:00Z', true, true),
					dep('M30', '2026-11-16T20:55:00Z')
				);
				expect(busBanner({ trips, evening: false, school }, now)).toEqual({
					text: 'School bus: the M30 at 7:40am is cancelled. Next: M30 at 7:55am.',
					tone: 'bad',
					seconds: 90
				});
			});

			it('says when it is 5 or more minutes late, and stays quiet under that', () => {
				const late = tripWith(dep('M30', '2026-11-16T20:46:00Z', true, false, 6));
				expect(busBanner({ trips: late, evening: false, school }, now)).toMatchObject({
					text: 'School bus: the M30 at 7:40am is 6 min late.',
					tone: 'warn'
				});
				const bit = tripWith(dep('M30', '2026-11-16T20:46:00Z', true, false, 3));
				expect(busBanner({ trips: bit, evening: false, school }, now)).toBeNull();
			});

			it('stays quiet in the evening, once school starts, and on a day without school', () => {
				const trips = tripWith(dep('M30', '2026-11-16T23:40:00Z', true, true));
				expect(busBanner({ trips, evening: true, school }, now)).toBeNull();
				expect(busBanner({ trips, evening: false, school }, at('2026-11-16T22:00:00Z'))).toBeNull(); // 9:00, school's in
				expect(busBanner({ trips, evening: false, school: [] }, now)).toBeNull(); // no school today
			});
		});

		it('fits three kids in three columns, dropping the quote from the strip', () => {
			const three = buildScreens({ ...data, kids: ['Kid1', 'Kid2', 'Kid3'] }, now)[0];
			expect(three.columns).toBe(3);
			expect(three.blocks!.map((b) => `${b.type}:${b.span ?? 1}`)).toEqual([
				'clock:1',
				'leave:1',
				'weather:1',
				'person:1',
				'person:1',
				'person:1'
			]);
			expect(Screen.safeParse(three).error).toBeUndefined();
		});

		it('stretches a short strip to fill its row', () => {
			const bare = buildScreens({ ...kid, trips: [], quote: null }, now)[0];
			expect(bare.blocks!.slice(0, 2).map((b) => `${b.type}:${b.span ?? 1}`)).toEqual([
				'clock:1',
				'weather:3'
			]);
		});

		it("isn't built in the evening, and Today takes over after school", () => {
			expect(buildScreens({ ...kid, evening: true }, now)[0].id).toBe('today');
			expect(defaultScreen(kid, now)).toBe('morning');
			expect(defaultScreen(kid, new Date('2026-11-17T04:30:00Z'))).toBe('today'); // 15:30
			expect(defaultScreen(data, now)).toBe('today');
		});

		it('gives each person a colour, kids first', () => {
			expect(peopleColours(kid)).toEqual({ Kid1: '#7fa7c9', Kid2: '#c99ab8' });
		});
	});
});
