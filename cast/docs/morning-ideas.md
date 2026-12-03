# Morning board: ideas

**Built (3 Dec, not committed, not deployed):** 1 Leave, not bus; 3 Puzzle; 4 Weekly note; 6 Bus banner; a school notices ticker. Go time, chips and the remote wait. Details in [Built](#built) below.

![The morning board as built: three kids, Cousin day, puzzle and notices ticker](screens/morning-ticker.png)

The ranked ideas and mocks are below. Mocks for 1–4 are in [`morning-ideas-mock.html`](morning-ideas-mock.html): open it in a browser, or add `?f=leave` (`now`, `go`, `puzzle`, `answer`) for one frame at TV size. Sections 1–4 describe the plan; where the build differs, Built wins.

## Built

What changed from the mocks, and why:

- **Leave, not bus.** `walkMins` on a bus trip in `ChotaConfig` (optional, left out of the real config for now). With it, the bus cell counts to bus less walk and the note says "M30 at 7:52am · 6 min walk". Without it, the count is to the bus, as before. The note adds "3 min late" in amber (from `scheduledAt` vs `estimatedAt`) and a line "Miss it: next M30 at 8:07". Kids on one trip share the first kid's walk, because trips group by stop and routes.
- **Each kid's leave time** sits in their column header, "Leave 7:46", in place of school hours until they've left, then the hours come back. It shows only for a trip with `walkMins`, on a school day, before that kid's school starts: with no walk set the header keeps the hours, as now. The mock's separate line under the header pushed chores off the column, so it moved up. It has no bus note: the strip has that.
- **Weekly note** (`pickPrintNotes`, the same line as the print) runs across the column under the name, with the nudge still in its place. That day the dates are left off, so chores stay on screen in a narrow column.
- **Puzzle** is the printed brief's puzzle for the day (`pickPuzzle`), in a bottom row (rows `[5, 8, 2]`). The answer is its first sentence ("He's playing Monopoly.", "An echo.", "2520."). It shows a minute before the first planned leave: the earliest trip's `targetTime` less its walk, or 7:59 with no target. It's worked out from config, not live bus times, so the answer doesn't hide again as buses move. A question or answer over 160 characters leaves the row off that day: 55 of the 98 puzzles fit. The row is short and zoomed small, so a text block with `reveal` draws as one line in large type.
- **Bus banner**: when the next kid bus is cancelled ("School bus: the M30 at 7:40am is cancelled. Next: M30 at 7:55am.") or 5+ min late. Sent with each minute's refresh until 10:00, for 90 s, so it goes soon after the bus is fine. The banner sits low on the screen and covers the bottom of the kid columns and the puzzle while it's up: the receiver's existing placement, left as is.
- **Notices ticker:** the school's Daily Notices for the day (`getSentralNotices`, `noticesForKid` by each kid's year) along the bottom, under the puzzle. The kids' lists merge newest first; a notice on several lists shows once, tagged with those kids in their colours, or "All" when every kid has it. It scrolls left at about 40 px a second on a 1080p screen and loops with no jump (two copies of the line, moved by one copy's width); it stands still when it all fits, and the minute's refresh doesn't restart it. Headers are school-written, so they render as plain text, never markdown or HTML. No notices, no row. A news-band look: a filled accent "NOTICES" tag, 4rem text on a faint band, a dot between items. Rows: `[5, 8, 1.8, 1.4]` with puzzle and ticker.
- **Weather cell:** a Lucide icon for the sky (sun, cloud-sun, rain, storm, …) beside the temperature, and a rain line from the print's `rainSummaryToday` ("Rain 3-5pm" in blue with an umbrella, or "No rain today" in grey; `weather.now.rain`). The morning board drops the temperature bars to make room. Big numbers (clock, bus, temperature) are medium weight, not light.
- **Known squeeze:** with four rows, a kid with the day's note, an event, a two-line nudge and two chores loses the last chore off the bottom of a narrow column (Kid1 in the screenshot). Moving the weekly note into the ticker as one "All" item would fix that and stop it repeating in every column.

Code: `src/lib/server/tv/screens.ts` (`catchable`, `leaveBlock`, `kidLeave`, `busBanner`, `revealAt`, `puzzleBlock`, `tickerBlock`), `tv/cast.ts` (sends the banner), and in `cast/` the schema plus `Leave`, `Person`, `Text` and `Ticker` blocks. The demo's Morning screen (`?demo&screen=kids`) shows each piece.

**Receiver deploy:** every new field is optional on an existing block (`leave.late`, `leave.next`, `person.leave`, `person.note`, `text.reveal`, `text.ticker`). The ticker is a field on `text`, not a new block type, so deploy order doesn't matter: an old receiver shows an empty "Notices" cell. and zod drops fields it doesn't know. Checked: a built board parses with the deployed schema (HEAD's `schema.ts`) and loses exactly those fields. So nothing is refused, but the live receiver shows the old board plus a puzzle row in tiny type with no answer. Deploy the receiver before or with chota. The banner works on the live receiver now.

**Not run with real data:** `gatherTv` (real buses, notes, puzzle, notices) only runs on the box. Tests and the preview used made-up data. The real config has `targetTime` on both kid trips and no `walkMins`, so until KO adds walks: the bus cell counts to the bus, headers keep school hours, the answer shows a minute before the earliest target time.

![An ordinary day: no note, school dates back](screens/morning-built-plain.png)

The mocks use three kid columns, the family's real count. With three columns the strip holds clock, bus and weather only: `morning()` cuts the quote cell (`.slice(0, columns)`). Anything new on the board needs its own row or a place inside an existing cell.

## Ranked

| #   | Idea                                                                                                                              | Value                                             | Effort | New data?                                                | Receiver change                                   |
| --- | --------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------- | ------ | -------------------------------------------------------- | ------------------------------------------------- |
| 1   | **Leave, not bus.** Count down to when to walk out, say if the bus is late, show the next bus. A leave time in each kid column.   | High: the one number everyone needs               | S      | Walk minutes per trip (config)                           | Optional fields on `leave` and `person`           |
| 2   | **Go time.** In the last 3 minutes, the bus cell spans two columns and the kid columns become "Take" lists.                       | High: replaces "have you got your…"               | M      | No. Uses the sports nudge, what to wear, printNotes      | Board state from chota; a `take` list on `person` |
| 3   | **Puzzle with a timed answer.** A kids' puzzle along the bottom. The answer fades in a minute before the first kids leave.        | Medium: delight, a reason to look                 | S      | No: curios `puzzles.json` (`rating: 'kids'`, short ones) | `reveal: { at, text }` on `text`                  |
| 4   | **Weekly note on the board.** The printNotes line (Cousin day) in the kid's column, above the nudge.                              | Medium: it lands on paper today but not on the TV | XS     | No                                                       | None: it fits `nudge`                             |
| 5   | **Sleeps-to chips** under the date: holidays, a birthday, camp.                                                                   | Medium: kids count these down anyway              | S      | Birthdays (config). Holidays: `schoolterms.ts`           | `countdowns` on `clock`                           |
| 6   | **Bus late or cancelled banner.** One line over any screen when the kids' bus is cancelled or 5+ min late.                        | Medium, on bad days                               | XS     | No: `scheduledAt` vs `estimatedAt`, `cancelled`          | None: the `banner` message exists                 |
| 7   | **Homework or to-dos due today** per kid, from the TickTick Family list.                                                          | Medium if the kids use it                         | M      | Map TickTick assignees to kids                           | None: `person.events` or a `chores` entry         |
| 8   | **Motion on change.** The minute digits roll, a finished event slides out and the rest move up, the bar's last minute glows once. | Low to medium: it feels alive without busy motion | S      | No                                                       | Svelte `tweened`, `flip`, CSS in the blocks       |
| 9   | **Picture of the day** (APOD or bootprint) faint behind the weather or clock.                                                     | Low at 7 am                                       | S      | No                                                       | `image` exists; needs a slot                      |

Left out: surf report and volleyball (weekend things), Spotify (not a morning glance), chore ticks from chat (chores have no done state to read yet).

## 1 · Leave, not bus

![Leave, not bus](screens/morning-idea-leave.png)

- **What changes:** "School bus in 12 min" becomes "Leave in 6 min". Under it: "Bus at 7:52 · 3 min late · 6 min walk" and "Miss it: next M30 at 8:07". Each kid column gets "Leave 7:46", so a kid on a later bus (Kid3, 8:04) sees their own time.
- **chota:** add `walkMins` to each bus trip in `ChotaConfig`. `leaveBlock` sets `at` = bus less walk. Late = `estimatedAt − scheduledAt`, already on every `BusDeparture`. Trips already carry `kids`, so `personBlock` can find each kid's next bus.
- **Receiver:** on `leave`, optional `late` (minutes) and `next` (instant plus route). On `person`, optional `leave: { at, late }`. Old receivers ignore unknown fields (zod objects strip them), so chota can send these before the receiver is deployed. A new block type is different: zod refuses the whole `screens` message, so deploy the receiver first.
- **Effort:** half a day for both sides plus tests.

## 2 · Go time

![Go time](screens/morning-idea-go.png)

- **What changes:** when the first leave time is 3 minutes away, the board switches. The clock shrinks, the countdown spans two columns in amber, and its border glows once a minute. Kid columns show only what to take. Kids leaving later stay dim, with their own leave time. It switches back once the bus has gone.
- **Take list:** today's sports nudge (`sportsNudge`), the wear line split per item ("Hat"), and a print note when it is about something to bring. A fixed list per kid (water bottle) can go in config if KO wants it.
- **chota:** a `goTime()` screen variant chosen in `buildScreens` by the clock. chota sends every minute, so the switch lands within a minute. That is close enough: the countdown runs on the TV.
- **Receiver:** `person.take` (a list), and the leave block's glow for its last 3 minutes. An `urgent` flag on `leave` could do the glow by itself.
- **Effort:** a day. Try 1 first. If the kids still miss the bus, build this.

## 3 · Puzzle with a timed answer

![Puzzle](screens/morning-idea-puzzle.png)
![Answer](screens/morning-idea-answer.png)

- **What changes:** a short bottom row (built: rows `[5, 8, 2]`) holds the day's puzzle and "Answer at 7:45". At that time the answer fades in, in amber.
- **chota:** `pickPuzzle` in `src/lib/server/puzzles.ts` already picks one a day and keeps the answer. Use the same day's pick as the printed brief, so the paper and the TV agree; skip the row on days it's too long (built: 160 characters). Reveal at the first leave time less one minute.
- **Receiver:** `text.reveal: { at, text }`, swapped in on the TV's own clock. Without it, the answer appears up to a minute late on chota's next send. That is fine for a first try with no receiver change: send two text blocks at different times.
- **Cost:** the third row shrinks the strip. In the mock the big numbers drop from 150 px to about 100 px. The receiver zooms each cell by its share of the screen, so this happens there too.
- **Effort:** half a day with the receiver field, an hour without.

## 4 · Weekly note, and 5 · sleeps-to chips

Both are in the puzzle mock above: "COUSIN DAY · Did you call Cousin1?" in Kid2's column, and "11 sleeps to holidays · 4 to Kid2's birthday" under the date.

- **Weekly note:** reuse the printNotes picker that another session is adding in `src/lib/server/print/`. Don't write a second one. Built as `person.note`, across the column, with the nudge kept.
- **Chips:** holidays from `getSchoolWeek` and the term dates in `schoolterms.ts`. Birthdays need a `birthday` field on each family member in config. Show at most two, nearest first, and only within 30 days.
- **Effort:** note XS. Chips S, plus the config field.

## Motion (idea 8)

The mock HTML can't show most of this, and a still can't show any of it. The rule: things move when something changes, never in a loop.

- Minute digits roll up (Svelte `tweened` or a CSS transform on the digit that changes).
- An event that ends slides out and the rest close up (`animate:flip` on the person's event list).
- The leave bar fills smoothly. In go time, its cell border glows once a minute. The mock's `go` frame shows the glow every 6 s so you can see it.
- The puzzle answer fades in from a blur over 2–3 s.
- Nothing bright moves on the black: OLED, 7 am, and the burn-in drift already moves the screen.

## The remote

The receiver handles the remote correctly on paper, but chota hears none of it. Nobody has checked which keys the Streamer's remote actually sends to the page.

**What the receiver does today** (`src/receiver/keys.ts`, `App.svelte`, `transport.ts`):

- **Back** (BrowserBack, Escape, Backspace, keyCodes 4, 8, 27, 166, 461) closes the app.
- **Left and right** switch screens: Morning, Today, Week, Home.
- **Up and down** move a focus ring over the rows. On the morning board those are each kid's events, dates and chores, in column order. The ring goes after a few seconds idle.
- **Every other key** (OK/Enter, media keys) goes to all senders as `{ type: 'key', key, code, keyCode, screen, item }`, where `item` is the focused row's id. The key keeps its default, so Home, volume and input still work.
- **Leaving the page** (hidden, or pagehide) calls `ctx.stop()`, so Home or an input switch frees the TV.

**Gaps:**

1. **chota can't hear keys.** `@khalido/home`'s cast `send` is "sent, not awaited" (`writes.d.ts`). There is no way to read the app's namespace, so OK presses go nowhere. Fixing this means a change in `@khalido/home`: something like `cast.messages(target, namespace)`, an async iterable of what the app sends back. Acks, errors and pongs come in on the same channel, so chota would also see a refused screen.
2. **Back ends the board for the morning.** `refreshTv` never relaunches, so a kid who presses Back gets a blank TV until 07:00 tomorrow. That is right for freeing the TV. But a stray Back at 7:30 is likely. Options: relaunch once if the board was closed within the first 10 minutes, or show "Press Back again to close" for 3 s.
3. **The Streamer remote has few keys.** From memory, not checked: a D-pad, OK, Back, Home, Assistant, a star button, input, volume, mute, power and app buttons. It has no digit or colour keys. Expect only the arrows, OK and Back to reach the page.

**What the remote could do on the morning board**, once chota hears keys:

| Key                          | Does                                                  | Needs                                                               |
| ---------------------------- | ----------------------------------------------------- | ------------------------------------------------------------------- |
| Left / right                 | Switch screens (as now)                               | Nothing                                                             |
| Up / down                    | Focus a row (as now)                                  | Nothing                                                             |
| OK on a chore                | Tick it; it strikes through on the board              | Key listening, a per-day chore done store, `chores[].done` (exists) |
| OK on a school date or event | Show its detail as a banner for 10 s (place and time) | Key listening; `banner` exists                                      |
| OK with no row focused       | Show the puzzle answer now (idea 3)                   | Key listening                                                       |
| OK in go time                | "Got it": that kid's Take list ticks off              | Idea 2 and key listening                                            |

Ticking chores is the one worth building: kids do the chore and tick it where they stand. The rest are nice to have.

### Test plan for this afternoon's cast

This only looks and listens: no code changes. It launches the receiver on the TV, which ends whatever is playing. Run from `cast/`.

1. **Keys and lifecycle (5 min).** Run:

   ```bash
   uv run --with pychromecast examples/listen.py "Living Room TV" 300
   ```

   Then press each button once, about two seconds apart, and note the order: OK, up, down, left, right, star, play/pause (if there is one), volume up, mute, Assistant. Read the output:
   - A `key` line for OK means OK reaches the page. Note its `key` and `keyCode`.
   - Arrows should print nothing, but the screen or focus ring should move on the TV.
   - The pong prints the user agent, `awake` and `lifecycle`.

2. **Focus on the morning board.** With the Morning screen up, press down a few times, then OK. The `key` line should carry `screen: 'morning'` and an `item` id (a chore or an event). If `item` is missing, Person rows need ids.
3. **Back.** Press Back last. If the board closes and the listener stops getting messages, Back reaches the page. If Google TV leaves to the home screen instead, the TV took Back. Either way, run `listen.py` again for 20 s and read `lifecycle` in the pong: it says what fired.
4. **Home and input.** Relaunch with `listen.py`, press Home, wait 10 s, then come back. Do the same with an input switch. `lifecycle` in the next pong shows whether each one hid the page and stopped the app.
5. **Screensaver.** Leave it running past the screensaver delay (if that's shorter than 30 min). Check that the board is still up and the pong says `awake: "lock held"`.

Write the results in `cast/docs/handover.md` § Not yet checked. They decide gap 2 and whether OK is worth wiring.

## Open for KO

1. Leave time in the header in place of school hours, until they leave: OK?
2. Walk minutes per trip: what are they? Nothing per kid changes until they're in `chota.config.ts`.
3. Birthdays in config: yes or no?
4. Go time: try it, or wait to see if 1 is enough?
5. Remote: build chore ticking with OK? It needs the `@khalido/home` listen change first.
6. A stray Back at 7:30: relaunch, ask for a second press, or leave it?
