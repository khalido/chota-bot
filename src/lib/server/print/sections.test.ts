/**
 * The data → PrintSection[] → text pipeline, end to end.
 *
 * `gatherBrief` (the I/O) isn't exercised here — we hand-build a representative
 * `BriefData` + `SchedulePeriod[]` and run it through `recipientToSections` /
 * `sectionsToText`. So this catches: a broken section builder, a section kind
 * missing from `sectionsToText`'s switch (which fails silently), the name
 * masthead, the kid's school+bus block, and any unintended change to the ASCII
 * layout. Pure + deterministic (fixed Dates, Sydney TZ). May 2026 = AEST (+10:00).
 *
 * Names + activities here are PLACEHOLDERS — real family data lives only in
 * the gitignored `chota.config.ts`. If you change the layout on purpose:
 * `bun run test:unit --run -u`, then eyeball the snapshot diff.
 */
import { describe, it, expect } from 'vitest';
import { recipientToSections, sectionsToText } from './sections';
import type { BriefData } from './brief';
import type { CalendarEvent } from '#lib/server/tools/calendar.ts';
import type { FamilyMember } from '#lib/config.ts';
import type { SchedulePeriod } from '#lib/server/tools/sentral.ts';

const FAMILY: FamilyMember[] = [
	{ name: 'Parent1', role: 'parent', aliases: ['Parent1', 'P1'] },
	{ name: 'Kid1', role: 'kid', aliases: ['Kid1'] },
	{ name: 'Kid2', role: 'kid', aliases: ['Kid2'] }
];

const EVENTS: CalendarEvent[] = [
	{
		id: 'e1',
		summary: 'Drop car for service',
		start: new Date('2026-05-12T22:30:00Z'),
		end: new Date('2026-05-12T23:00:00Z'),
		isAllDay: false
	},
	{
		id: 'e2',
		summary: 'Kid1 lesson',
		start: new Date('2026-05-13T05:30:00Z'),
		end: new Date('2026-05-13T06:15:00Z'),
		isAllDay: false
	},
	{
		id: 'e3',
		summary: 'Bin night',
		start: new Date('2026-05-12T14:00:00Z'),
		end: new Date('2026-05-13T14:00:00Z'),
		isAllDay: true
	}
];

const DATA: BriefData = {
	now: new Date('2026-05-13T20:45:00Z'), // not used by the renderers; just satisfies the type
	date: 'Wednesday 13 May',
	printedAt: 'Wed 13th May, 6:45am',
	weatherLines: [
		'[ PARTLY SUNNY ]  18C now (feels 22C)',
		'rain 1-3pm  ::##::',
		'-> 17-19C today, wind 12km/h',
		'tmrw: light rain, 14-16C'
	],
	weatherIcon: 'cloud-sun',
	events: EVENTS,
	family: FAMILY,
	kids: ['Kid1', 'Kid2'],
	schoolBus: [{ kids: ['Kid1', 'Kid2'], line: '501 at 7:35am, 7:45am, 7:55am' }],
	schoolWeek: { term: 1, week: 3 },
	schoolUpcoming: [
		{ label: 'School Development Day', when: 'Fri 6 Mar' },
		{ label: 'School holidays', when: 'Tue 7 Apr–Fri 17 Apr' }
	],
	schoolNews: [],
	schoolBreak: null,
	chores: [
		{ person: 'Kid1', chores: ['Walk and feed the dog'] },
		{ person: 'Kid2', chores: ['Empty + load the dishwasher'] }
	],
	todos: [
		{ title: 'Sign the excursion form', people: ['Kid1'], when: 'today' },
		{ title: 'Pack swimming gear', people: ['Kid1'], when: 'overdue' },
		{ title: 'Return library books', people: ['Kid2'], when: 'overdue' },
		{ title: 'Bring library bag', people: ['Kid1'], when: 'tomorrow' },
		{ title: 'Book the dentist', people: [], when: 'today' },
		{ title: 'Renew car rego', people: ['Parent1'], when: 'today' }
	],
	puzzle: {
		question:
			'A 3x3x3 cube is painted red, then cut into 27 small cubes. How many have NO red face?',
		answer: '1 — the centre cube.',
		category: 'classic',
		rating: 'family',
		source: 'test-fixture'
	},
	lastPuzzle: {
		question: 'What has keys but cannot open a single lock?',
		answer: 'A piano. Its keys play notes; none of them opens anything.',
		category: 'riddle',
		rating: 'kids',
		source: 'test-fixture'
	},
	funQuote: { kind: 'tv', quote: 'Ah, duck cake!', speaker: 'Bandit', title: 'Bluey' },
	shoppingItems: ['Choc', 'Hot Choc Powder (Cadbury)', 'Coriander', 'Salt for the salt grinder'],
	fact: {
		text: 'Earth is the only planet in the solar system not named after a Greek or Roman god.'
	},
	notes: [],
	closing: ''
};

const KID1_SCHEDULE: SchedulePeriod[] = [
	{
		start: new Date('2026-05-12T22:50:00Z'), // 08:50 Sydney
		end: new Date('2026-05-12T23:50:00Z'), // 09:50 Sydney
		summary: '7CRE&: Creativity Yr7',
		subject: 'Creativity Yr7',
		code: '7CRE&',
		room: '1D.02',
		teacher: 'Ms Example Teacher',
		period: 1
	},
	{
		start: new Date('2026-05-13T00:45:00Z'), // 10:45 Sydney
		end: new Date('2026-05-13T01:45:00Z'), // 11:45 Sydney
		summary: 'SSVOLLEY3: Social Volleyball 3 Sport',
		subject: 'SOCIAL VOLLEYBALL 3 SPORT',
		code: 'SSVOLLEY3',
		room: '3D.04',
		teacher: 'Mr Sample Staff',
		period: 2
	}
];

describe('print pipeline', () => {
	it("puts the day's note first on a kid's sheet, never a parent's", () => {
		const d = {
			...DATA,
			notes: [{ title: 'CALL YOUR COUSIN', headline: 'Did you call? 📞', line: 'Go on.' }]
		};
		const kid = recipientToSections('Kid1', d, KID1_SCHEDULE);
		// Unnumbered, so WEATHER stays 01 on the note's day too.
		expect(kid[0]).toMatchObject({
			n: 0,
			kind: 'note',
			headline: 'Did you call? 📞',
			line: 'Go on.'
		});
		expect(kid[1]).toMatchObject({ n: 1, title: 'WEATHER' });
		const text = sectionsToText(DATA.date, kid, '', 'Kid1', DATA.printedAt);
		expect(text).toContain('CALL YOUR COUSIN\nDid you call? 📞  [ ]\nGo on.\n\n01 WEATHER');
		expect(recipientToSections('Parent1', d).some((s) => s.title === 'CALL YOUR COUSIN')).toBe(
			false
		);
	});

	it('kid brief — name masthead, school section with code/teacher/room + bus + sport reminder', () => {
		const text = sectionsToText(
			DATA.date,
			recipientToSections('kid1', DATA, KID1_SCHEDULE),
			DATA.closing,
			'Kid1',
			DATA.printedAt
		);
		expect(text).toMatchInlineSnapshot(`
			"Wednesday 13 May                          Kid1

			01 WEATHER
			[ PARTLY SUNNY ]  18C now (feels 22C)
			rain 1-3pm  ::##::
			-> 17-19C today, wind 12km/h
			tmrw: light rain, 14-16C

			02 SCHOOL · T1 Wk3
			Creativity Yr7  8:50-9:50am  1D.02
			  with Ms E. Teacher (7CRE&)
			SOCIAL VOLLEYBALL 3 SPORT  10:45-11:45am  3D.04
			  with Mr S. Staff (SSVOLLEY3)
			  -> Take sports stuff!
			  School Development Day — Fri 6 Mar
			  School holidays — Tue 7 Apr–Fri 17 Apr
			  501 at 7:35am, 7:45am, 7:55am

			03 TODAY
			8:30-9am     Drop car for service
			3:30-4:15pm  Lesson  (Kid1)
			all day      Bin night

			04 TODOS
			overdue      Pack swimming gear  (Kid1)
			             Sign the excursion form  (Kid1)
			tmrw         Bring library bag  (Kid1)

			05 CHORES
			Kid1: Walk and feed the dog
			Kid2: Empty + load the dishwasher

			06 SHOPPING
			Choc, Hot Choc Powder, Coriander,
			Salt for the salt g…

			07 PUZZLE
			A 3x3x3 cube is painted red, then cut into 27 small cubes. How many have NO red face?
			Last puzzle: A piano.

			08 QUOTE
			Ah, duck cake!
			— Bandit, Bluey

			09 DID YOU KNOW
			Earth is the only planet in the solar system not named after a Greek or Roman god.

			printed Wed 13th May, 6:45am"
		`);
	});

	it('school holidays — the SCHOOL slot shows a countdown, not a timetable', () => {
		const text = sectionsToText(
			DATA.date,
			recipientToSections(
				'kid1',
				{ ...DATA, schoolBreak: { resumesLabel: 'Mon 20 Apr', days: 9 } },
				[]
			),
			DATA.closing,
			'Kid1',
			DATA.printedAt
		);
		expect(text).toMatchInlineSnapshot(`
			"Wednesday 13 May                          Kid1

			01 WEATHER
			[ PARTLY SUNNY ]  18C now (feels 22C)
			rain 1-3pm  ::##::
			-> 17-19C today, wind 12km/h
			tmrw: light rain, 14-16C

			02 SCHOOL
			School holidays
			9 days till school — back Mon 20 Apr

			03 TODAY
			8:30-9am     Drop car for service
			3:30-4:15pm  Lesson  (Kid1)
			all day      Bin night

			04 TODOS
			overdue      Pack swimming gear  (Kid1)
			             Sign the excursion form  (Kid1)
			tmrw         Bring library bag  (Kid1)

			05 CHORES
			Kid1: Walk and feed the dog
			Kid2: Empty + load the dishwasher

			06 SHOPPING
			Choc, Hot Choc Powder, Coriander,
			Salt for the salt g…

			07 PUZZLE
			A 3x3x3 cube is painted red, then cut into 27 small cubes. How many have NO red face?
			Last puzzle: A piano.

			08 QUOTE
			Ah, duck cake!
			— Bandit, Bluey

			09 DID YOU KNOW
			Earth is the only planet in the solar system not named after a Greek or Roman god.

			printed Wed 13th May, 6:45am"
		`);
	});

	it('person with no school timetable — household sections + name masthead', () => {
		const text = sectionsToText(
			DATA.date,
			recipientToSections('parent1', DATA, []),
			DATA.closing,
			'Parent1',
			DATA.printedAt
		);
		expect(text).toMatchInlineSnapshot(`
			"Wednesday 13 May                       Parent1

			01 WEATHER
			[ PARTLY SUNNY ]  18C now (feels 22C)
			rain 1-3pm  ::##::
			-> 17-19C today, wind 12km/h
			tmrw: light rain, 14-16C

			02 TODAY
			8:30-9am     Drop car for service
			3:30-4:15pm  Lesson  (Kid1)
			all day      Bin night
			             Renew car rego  (Parent1)

			03 CHORES
			Kid1: Walk and feed the dog
			Kid2: Empty + load the dishwasher

			04 TODOS
			overdue      Pack swimming gear  (Kid1)
			overdue      Return library books  (Kid2)
			             Sign the excursion form  (Kid1)
			             Book the dentist  (Todos)
			tmrw         Bring library bag  (Kid1)

			05 SHOPPING
			Choc, Hot Choc Powder, Coriander,
			Salt for the salt g…

			06 PUZZLE
			A 3x3x3 cube is painted red, then cut into 27 small cubes. How many have NO red face?
			Last puzzle: A piano.

			07 QUOTE
			Ah, duck cake!
			— Bandit, Bluey

			printed Wed 13th May, 6:45am"
		`);
	});

	it('weekend family sheet — one print, every event + every open task, no SCHOOL', () => {
		const text = sectionsToText(
			DATA.date,
			recipientToSections('family', DATA, []),
			DATA.closing,
			'Family',
			DATA.printedAt
		);
		expect(text).toMatchInlineSnapshot(`
			"Wednesday 13 May                        Family

			01 WEATHER
			[ PARTLY SUNNY ]  18C now (feels 22C)
			rain 1-3pm  ::##::
			-> 17-19C today, wind 12km/h
			tmrw: light rain, 14-16C

			02 TODAY
			8:30-9am     Drop car for service
			3:30-4:15pm  Lesson  (Kid1)
			all day      Bin night
			overdue      Pack swimming gear  (Kid1)
			overdue      Return library books  (Kid2)
			             Sign the excursion form  (Kid1)
			             Book the dentist  (Todos)
			             Renew car rego  (Parent1)
			tmrw         Bring library bag  (Kid1)

			03 CHORES
			Kid1: Walk and feed the dog
			Kid2: Empty + load the dishwasher

			04 SHOPPING
			Choc, Hot Choc Powder, Coriander,
			Salt for the salt g…

			05 PUZZLE
			A 3x3x3 cube is painted red, then cut into 27 small cubes. How many have NO red face?
			Last puzzle: A piano.

			06 QUOTE
			Ah, duck cake!
			— Bandit, Bluey

			07 DID YOU KNOW
			Earth is the only planet in the solar system not named after a Greek or Roman god.

			printed Wed 13th May, 6:45am"
		`);
	});

	it('evening brief — TOMORROW heading, no puzzle/fact tail, "recently bought" recap', () => {
		const text = sectionsToText(
			DATA.date,
			recipientToSections(
				'parent1',
				{ ...DATA, day: 'tomorrow', boughtRecently: ['Oat milk', 'Bananas'] },
				[]
			),
			DATA.closing,
			'Parent1',
			DATA.printedAt
		);
		expect(text).toMatchInlineSnapshot(`
			"Wednesday 13 May                       Parent1

			01 WEATHER
			[ PARTLY SUNNY ]  18C now (feels 22C)
			rain 1-3pm  ::##::
			-> 17-19C today, wind 12km/h
			tmrw: light rain, 14-16C

			02 TOMORROW
			8:30-9am     Drop car for service
			3:30-4:15pm  Lesson  (Kid1)
			all day      Bin night
			             Renew car rego  (Parent1)

			03 CHORES
			Kid1: Walk and feed the dog
			Kid2: Empty + load the dishwasher

			04 TODOS
			overdue      Pack swimming gear  (Kid1)
			overdue      Return library books  (Kid2)
			             Sign the excursion form  (Kid1)
			             Book the dentist  (Todos)
			tmrw         Bring library bag  (Kid1)

			05 SHOPPING
			Choc, Hot Choc Powder, Coriander,
			Salt for the salt g…

			Recently bought:
			Oat milk, Bananas

			printed Wed 13th May, 6:45am"
		`);
	});

	// Weekend lookahead (gatherBrief populates `weekendEvents` on Fri & Sat only).
	// Sat (Sydney) all-day + Sun 12–2pm, to prove the day prefix on each line.
	const WEEKEND_EVENTS: CalendarEvent[] = [
		{
			id: 'w1',
			summary: 'Soccer carnival',
			start: new Date('2026-05-15T14:00:00Z'), // Sat 16 May 00:00 Sydney
			end: new Date('2026-05-16T14:00:00Z'),
			isAllDay: true
		},
		{
			id: 'w2',
			summary: 'Grandma visits',
			start: new Date('2026-05-17T02:00:00Z'), // Sun 17 May 12:00 Sydney
			end: new Date('2026-05-17T04:00:00Z'),
			isAllDay: false
		}
	];

	it('kid Friday brief — WEEKEND section lists family events day-prefixed', () => {
		const sections = recipientToSections(
			'kid1',
			{ ...DATA, weekendEvents: WEEKEND_EVENTS },
			KID1_SCHEDULE
		);
		const weekend = sections.find((s) => s.title === 'WEEKEND');
		expect(weekend).toMatchObject({
			kind: 'events',
			events: [
				{ time: 'Sat all day', summary: 'Soccer carnival' },
				{ time: expect.stringMatching(/^Sun /), summary: 'Grandma visits' }
			]
		});
	});

	it('kid brief without weekendEvents has no WEEKEND section', () => {
		const sections = recipientToSections('kid1', DATA, KID1_SCHEDULE);
		expect(sections.find((s) => s.title === 'WEEKEND')).toBeUndefined();
	});

	it('family Saturday sheet — THIS WEEKEND spans Sat+Sun', () => {
		const sections = recipientToSections('family', { ...DATA, weekendEvents: WEEKEND_EVENTS });
		const block = sections.find((s) => s.title === 'THIS WEEKEND');
		expect(block).toMatchObject({ kind: 'events' });
		const times = block && block.kind === 'events' ? block.events.map((e) => e.time) : [];
		expect(times.some((t) => t.startsWith('Sat'))).toBe(true);
		expect(times.some((t) => t.startsWith('Sun'))).toBe(true);
		// The plain TODAY block is replaced by the weekend one on the family sheet.
		expect(sections.find((s) => s.title === 'TODAY')).toBeUndefined();
	});
});

describe('school news', () => {
	const item = (title: string, when = '', date?: string) => ({
		title,
		when,
		...(date ? { date } : {})
	});
	const camp = item('Year 9 Camp', 'Mon 8:00am', '2026-05-18');
	const d: BriefData = {
		...DATA,
		now: new Date('2026-05-15T08:00:00Z'), // Friday 18:00
		schoolNews: [
			{ kid: 'Kid1', items: [item('Photos', 'today', '2026-05-15'), camp, item('Choir sign up')] },
			{ kid: 'Kid2', items: [camp] }
		]
	};
	const titled = (who: string, title: string, data = d) =>
		recipientToSections(who, data).find((s) => s.title === title);

	it("prints on the kid's own sheet, timetable or not, and not on a parent's", () => {
		expect(titled('kid1', 'SCHOOL NEWS')).toMatchObject({
			events: [
				{ time: 'today', summary: 'Photos' },
				{ time: 'Mon 8:00am', summary: 'Year 9 Camp' },
				{ time: '', summary: 'Choir sign up' }
			]
		});
		expect(titled('parent1', 'SCHOOL NEWS')).toBeUndefined();
		expect(titled('kid1', 'SCHOOL NEWS', DATA)).toBeUndefined();
	});

	it("puts only Monday's events on the family sheet, once, tagged with both kids", () => {
		expect(titled('family', 'SCHOOL')).toMatchObject({
			events: [{ time: 'Mon 8:00am', summary: 'Year 9 Camp', people: ['Kid1', 'Kid2'] }]
		});
		expect(titled('family', 'SCHOOL', DATA)).toBeUndefined();
	});
});
