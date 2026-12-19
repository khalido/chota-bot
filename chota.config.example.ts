/**
 * Chota config — committed example.
 *
 * Copy this file to `chota.config.ts` (gitignored) and fill in real values.
 * The dev server won't start without `chota.config.ts` present.
 *
 *   cp chota.config.example.ts chota.config.ts
 *
 * Edit chota.config.ts to match your family. Types come from src/lib/config.ts.
 */
import { defineChota } from './src/lib/config';

export default defineChota({
	// Google-account emails allowed into /admin + the gated APIs (agent chat,
	// log tail, sentral cache). Empty list = nobody gets in (fail closed).
	adminEmails: ['parent1@example.com'],
	// The content API (docs/jaldi.md): whose private saves it serves, and the
	// blog's tags the save step suggests from. Token: CHOTA_TOKEN in .env.
	contentApi: { person: 'Parent1', tags: ['ai', 'books', 'science', 'kids'] },
	// People the bot recognises in calendar event titles. `aliases` are matched
	// case-insensitively (nicknames, initials). Used to tag events on the print.
	family: [
		// `whatsapp` (E.164) puts someone on the WhatsApp allowlist.
		{
			name: 'Parent1',
			role: 'parent',
			aliases: ['Parent1', 'P1'],
			whatsapp: '+61400000001',
			email: 'parent1@example.com', // their TickTick account, for assigning tasks
			telegram: 100000001 // Telegram user id — /start shows it
		},
		{ name: 'Parent2', role: 'parent', aliases: ['Parent2', 'P2'] },
		{ name: 'Kid1', role: 'kid', aliases: ['Kid1', 'K1'], born: 2014 }, // born: birth year, so chota answers at their age
		{ name: 'Kid2', role: 'kid', aliases: ['Kid2', 'K2'] },
		{ name: 'Kid3', role: 'kid', aliases: ['Kid3', 'K3'] }
	],
	kids: [
		{
			name: 'Kid1',
			// walkMins (optional): door to stop, so the TV says when to leave, not when the bus comes.
			buses: [
				{ label: 'school', stop: '0000000', routes: ['123'], targetTime: '08:00', walkMins: 5 }
			],
			// Weekend volleyball (optional): the kid's next game + duty roster on
			// the Friday-evening family sheet. `draw` is the division page URL,
			// copy-pasted from volleyballnsw.com.au; `team` matches as a
			// case-insensitive substring (the site's spelling varies per page).
			// If the club fields several teams in one division ("… CLUB A" and
			// "… CLUB B"), configure the FULL name including the suffix — a bare
			// club name would match the sibling team too.
			volleyball: {
				team: 'SOME VOLLEYBALL CLUB',
				division: 'YSVL - Under 15 Girls',
				draw: 'https://www.volleyballnsw.com.au/games/00000/00000'
			}
		},
		{
			name: 'Kid2',
			buses: [{ label: 'school', stop: '0000000', routes: ['123', '456'], targetTime: '08:00' }]
		},
		{
			name: 'Kid3',
			buses: []
		}
	],
	chores: {
		definitions: {
			dish: 'Empty + load the dishwasher',
			dog: 'Walk and feed the dog'
		},
		rotation: {
			Mon: { dish: 'Kid1', dog: 'Kid3' },
			Tue: { dish: 'Kid3', dog: 'Kid2' },
			Wed: { dish: 'Kid2', dog: 'Kid1' },
			Thu: { dish: 'Kid1', dog: 'Kid2' },
			Fri: { dish: 'Kid3', dog: 'Kid1' },
			Sat: { dish: 'Kid1', dog: 'Kid2' },
			Sun: { dish: 'Kid2', dog: 'Kid3' }
		}
	},
	home: {
		suburb: 'Sydney',
		lat: -33.86,
		lon: 151.18,
		// Local surf report from the Randwick City Council lifeguard feed.
		// `name` must match a beach in that feed ("Maroubra",
		// "Clovelly"). Omit to disable. Randwick-council beaches only for now.
		beach: { name: 'Maroubra' } // placeholder — set your own in chota.config.ts
	},
	// Your library: the system (only City of Sydney so far), the branch to
	// collect reserves at (as the reserve form names it), and nearby branches,
	// nearest first. The member barcode + PIN go in .env.
	library: {
		system: 'city-of-sydney',
		pickup: 'Newtown Library',
		branches: ['Newtown', 'Glebe']
	},
	school: { region: 'NSW', division: 'E' }, // division: 'E' (Eastern) or 'W' (Western) NSW
	// Google Calendar to read for the family schedule. List your calendar IDs
	// from /admin (after signing in with Google), paste the right one here.
	calendar: { id: 'your-family-calendar-id@group.calendar.google.com' },
	ticktick: {
		// internal name → exact TickTick list name. Only lists mapped here are
		// visible to the bot; private lists stay invisible. Adjust to your setup —
		// these are the names the chota-bot reference family uses:
		// Order matters — it's the order lists appear on /lists. Shopping leads:
		// it's the most-churned list (items added + ticked off daily).
		lists: {
			shopping: 'Shopping', // everyday items / groceries — shown in full on every brief
			family: 'Family', // shared family to-dos / reminders — surfaced on the briefs per assignee
			watch: 'Watch', // TV, movies, YouTube — things to watch together
			notes: 'Notes' // general family notes
		}
	},
	// A weekly note at the top of each kid's morning brief, one line a week in turn.
	printNotes: [
		{
			day: 'Wed',
			title: 'COUSIN DAY',
			lines: [
				'Did you call Cousin1?! 📞',
				'Did you call Cousin1?! 🐌 Even a snail would have by now.'
			]
		}
	],
	// Thermal printer (MUNBYN ITPP098P or similar 80mm ESC/POS). Vendor/product
	// IDs from `lsusb` / `system_profiler SPUSBDataType`. Column width is set in
	// code (Font A ≈ 46 cols on an 80mm head); the "test" print's ruler confirms.
	printer: { vendorId: 0x0483, productId: 0x5743 },
	// Where the bot's own messages (alerts, later nudges) go; fallback if that fails.
	channels: { default: 'telegram', fallback: 'whatsapp' },
	// Alerts (failed jobs, printer problems) go to telegram.notifyChatIds;
	// during quietHours they arrive without a sound.
	alerts: { quietHours: { from: '21:00', to: '06:30' } },
	// Telegram chat IDs — token + username are in .env. notifyChatIds receive
	// proactive pushes (alerts etc); allowedChatIds whitelist who
	// the bot will answer back to once inbound (Phase 3) lands.
	telegram: { notifyChatIds: [], allowedChatIds: [] },
	// Speaking on the box's speaker (docs/audio.md). volume is chota's own level
	// (0–1); the speaker's knob and the output stay at full.
	speech: {
		model: 'google/gemini-3.8-flash-tts',
		voice: 'Kore',
		style: 'Warm, dry and unhurried, like a family butler; a little brighter with the kids.',
		volume: 0.55,
		// Where the music is turned down to (0–100) while chota speaks. Default 20.
		// An announcement marked important pauses the music.
		duckTo: 20,
		quietHours: { from: '21:00', to: '07:00' },
		perHour: 6,
		announcers: ['Parent1', 'Parent2']
	},
	// The feed reader (docs/feeds.md): pulled hourly, a year kept, judged by Jev.
	// topic is what it's about; `for` who it's for (default family).
	feeds: [
		{ url: 'https://simonwillison.net/atom/everything/', topic: 'ai', for: 'ko' },
		{
			url: 'https://hn.algolia.com/api/v1/search_by_date?tags=story&numericFilters=num_comments%3E80,points%3E100&hitsPerPage=50',
			topic: 'tech',
			for: 'ko'
		},
		{ url: 'https://www.dawn.com/feeds/pakistan/', topic: 'pakistan', for: 'ko' },
		{ url: 'https://www.quantamagazine.org/feed/', topic: 'science' },
		{ url: 'https://www.snexplores.org/feed', topic: 'kids', for: 'kids' },
		{
			url: 'https://theconversation.com/au/topics/curious-kids-36782/articles.atom',
			topic: 'kids',
			for: 'kids',
			noRewrite: true
		}
	],
	// Spotify via the Soloist speaker (docs/spotify.md). Favourites map a word
	// the family uses to a Spotify link or URI; these IDs are placeholders.
	music: {
		deviceName: 'Chota',
		maxVolume: 60,
		favourites: {
			friday: 'https://open.spotify.com/playlist/PLACEHOLDER0000000000001',
			dinner: 'spotify:playlist:PLACEHOLDER0000000000002'
		}
	}
});
