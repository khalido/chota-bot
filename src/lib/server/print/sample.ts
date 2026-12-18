/**
 * A made-up sheet for the README and for trying the layout without live data:
 * a family in Cupertino, nobody real. Served at `/print/sample`; the README's
 * picture is a screenshot of it (docs/images/sample-brief.png).
 */
import type { PrintSection } from './sections.ts';

export const SAMPLE_BRIEF: {
	who: string;
	date: string;
	sections: PrintSection[];
	closing: string;
	printedAt: string;
} = {
	who: 'maya',
	date: 'Thursday, December 18',
	printedAt: 'Thu Dec 18, 6:45am',
	closing: '',
	sections: [
		{
			n: 1,
			title: 'WEATHER',
			kind: 'weather',
			icon: 'sun',
			lines: [
				'[ SUNNY ]  48F now (feels 45F)',
				'-> 44-61F today, wind 6mph',
				'tmrw: high cloud, 46-63F'
			]
		},
		{
			n: 2,
			title: 'SCHOOL · Day B',
			kind: 'schedule',
			rows: [
				{ time: '8:10-9:05am', subject: 'Math 7', room: 'B12', teacher: 'Ms R. Alvarez' },
				{ time: '9:10-10:05am', subject: 'Science 7', room: 'Lab 3', teacher: 'Mr D. Okafor' },
				{ time: '10:20-11:15am', subject: 'PE', room: 'Gym', teacher: 'Coach T. Park' },
				{ time: '11:20am-12:15pm', subject: 'Robotics', room: 'C4', teacher: 'Ms J. Chen' }
			],
			reminder: 'Take your PE clothes!',
			upcoming: [{ label: 'Winter break', when: 'Dec 22–Jan 2' }],
			busLine: 'Bus 23 at 7:32am, 7:47am'
		},
		{
			n: 3,
			title: 'SCHOOL NEWS',
			subhead: true,
			kind: 'events',
			events: [
				{ time: 'Fri', summary: 'Science fair sign-ups close', people: [] },
				{ time: 'today', summary: 'Ugly sweater day', people: [] }
			],
			tasks: []
		},
		{
			n: 4,
			title: 'TODAY',
			kind: 'events',
			events: [
				{ time: '3:30-4:30pm', summary: 'Robotics club', people: ['Maya'] },
				{ time: '6pm', summary: 'Tacos at Grandma and Grandpa’s', people: [] },
				{ time: 'all day', summary: 'Recycling out tonight', people: [] }
			],
			tasks: []
		},
		{
			n: 5,
			title: 'TODOS',
			subhead: true,
			kind: 'events',
			events: [],
			tasks: [
				{ title: 'Library books back', when: 'overdue', people: ['Maya'], daysLate: 2 },
				{ title: 'Practice piano, 20 minutes', when: 'today', people: ['Maya'] },
				{ title: 'Sign the field trip form', when: 'tomorrow', people: ['Maya'] }
			]
		},
		{
			n: 6,
			title: 'CHORES',
			kind: 'chores',
			rows: [
				{ person: 'Maya', chores: 'Feed Biscuit and fill her water' },
				{ person: 'Leo', chores: 'Unload the dishwasher' }
			]
		},
		{
			n: 7,
			title: 'SHOPPING',
			kind: 'shopping',
			items: ['Oat milk', 'Avocados', 'Sourdough', 'Tortillas', 'Clementines'],
			bought: []
		},
		{
			n: 8,
			title: 'PUZZLE',
			kind: 'puzzle',
			q: 'A farmer has 17 sheep. All but 9 run away. How many are left?'
		},
		{
			n: 9,
			title: 'DID YOU KNOW',
			kind: 'fact',
			text: 'Octopuses have three hearts, and their blood is blue.'
		}
	]
};
