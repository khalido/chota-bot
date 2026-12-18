# Handover — 2026-12-18

Read [`CLAUDE.md`](../CLAUDE.md) first (§ Rules for every agent applies to all work here), then this.

## Where things stand

- **The Pi runs the latest `main`** (deployed 18 Dec). `curl chota/api/health?format=json` shows the running commit and every job's last run.
- **Feed reader** ([`feeds.md`](feeds.md), the spec): live. 24 feeds fetched hourly, judged at :10, digests written at :20. The agent's `news` tool lists stories and opens a stored one ("tell me more about the second one"). An HN story whose article can't be read gets no digest.
- **Hacker News** now comes from its own search API (`hn.algolia.com`). `hnrss.org`'s filtered feeds stopped answering, so HN brought in nothing from 10 to 13 Dec.
- **TV board** (Living Room, Cast): up at 07:00 every day, closed at 08:30. If it's still showing after 15:00 it switches to the Today screen. Design: [`cast/README.md`](../cast/README.md), [`cast/docs/handover.md`](../cast/docs/handover.md).
- **School news on the kids' sheets:** shipped 15 Dec. Rules in [`tools.md`](tools.md) § Sentral. After a week of real sheets, tune the threshold in `decisions/school-news.json`, then add one-line summaries from the text.
- **Kid mode** (deployed 18 Dec): `kidHint` in `agent/prompts.ts`, added per turn by `channels/index.ts > turnHint`. The first kid is on the WhatsApp allowlist since 18 Dec; add `born` years to each kid in `chota.config.ts`.
- **Calendar events from chat** (deployed 18 Dec, `ed32f7d`): `calendar_add` + `calendar-requests.ts`. A card lists the events with clashes; a parent's 👍 on it adds them; a kid's request goes to both parents' WhatsApp. After deploying, a parent must sign in again at `http://chota/login` (the Google scope widened to `calendar.events`); until then a 👍 replies that it needs the sign-in.
- **Admin** (deployed 18 Dec): one shared bar (`routes/admin/+layout.svelte`), status rules in `lib/server/admin-status.ts`, a new Chats tab (`lib/server/admin-chats.ts`). Pages render with shadcn-svelte; `components.json` points its CLI at `.svelte-kit/tsconfig.json`. To look at `/admin` locally you need a sign-in; there's no bypass, by design.
- **Sheets:** to-dos with no title are skipped; names the tag shows come off the front of titles (`people.ts > withoutLeadingNames`).
- **curios** (sibling repo) has its own `docs/handover.md`: sourced puzzles, a facts dataset to replace bootprint, a Jev judging step. KO is running another agent on it.
- **Prints, reminders, WhatsApp, Telegram:** live, nothing in progress.

## Next, in order

1. **Weekly kids' science A4**, then **KO's A4 morning brief**. Plan in [`feeds.md`](feeds.md) § Next. Black and white, on the Brother laser.
2. `ko` on the Pi as an agent tool for occasional asks (flights, papers, YouTube), once KO has finished improving it. What runs often stays in chota's TypeScript.
3. `tools/wikipedia.ts`: daily featured content.

Keep fetch and judge as two jobs: KO wants to change the judging without touching the fetching.

## Small tasks for another agent

Each stands alone, was checked against the code on 13 Dec, and needs no Pi, printer or `.env` value. One task per branch. Write the failing test first, run the full check, and leave the diff for KO.

1. **Keep the WhatsApp write emoji only when the write worked.** In `channels/whatsapp.ts`, `wrote` is set as soon as a write tool starts, so a quiet group message keeps ✍️ even when the add failed. Keep it only if a write's result passes `changedSomething()` (`agent/errors.ts`); otherwise clear it.
   **Done when:** tests cover a write that worked, one that failed, and one failed plus one that worked.
2. **Print `--` for missing weather.** `tools/weather.ts` turns a missing temperature, humidity, wind or UV into 0, so a gap reads as a real 0°. Make the fields nullable and follow the type errors: `print/weather-block.ts`, `tv/screens.ts`, `agent/tools/weather.ts`, `Weather.svelte`, `Clock.svelte`, `TodayScreen.svelte`, `/weather`, `/admin`. Leave missing values out of averages and highs. Add no footer to the print.
   **Done when:** a missing value shows as `--` everywhere, and a real 0 still shows as 0.
3. **Save a resent file once.** `channels/files.ts > saveFile` puts `Date.now()` in the name, so a retried message saves a second copy. The same chat and message ID should give the same path; messages with no ID must stay unique. Keep the filename cleaning.
   **Done when:** a new `files.test.ts` covers both, writing to a temp folder.
4. **One helper for the daily puzzle.** `dailyPuzzle` (`tv/screens.ts`) and `pickDaily` (`print/brief.ts`) both mean "pick, or log and return null". Share one, with the log area and wording passed in. `puzzles.ts` caches its list, so tests must reset modules.
5. **Cooldown on `POST /api/print/[kind]`.** The route is public on the LAN and every call prints. Wait for KO's rule first (Open calls). Mock the printer in tests.

## Bigger pieces, talk to KO before building

In the order they look worth doing:

1. **School notices and the calendar in chat:** "what's on for Kid1 this week?" The notices' full text and the calendar are saved (`tools/sentral-notices.ts`, `school-news.ts`); leave out other students' names. Under a day.
2. **Family memory** and a prompt per person: [`memory.md`](memory.md). 1–2 days.
3. **Scheduled asks** (a reminder that runs the agent), and with them a school-morning WhatsApp message that stays silent on dull days: [`jobs.md`](jobs.md), [`whatsapp.md`](whatsapp.md) § The morning message. 2–3 days.
4. **Say when a source failed** on the print. An empty TODAY on a bad morning reads as a free day. Changes the sheet, so KO decides.
5. **Fewer agent tools:** write about 10 test asks against the real model, then merge the 27 by intent (TickTick, music, school).
6. **A `print` tool for the agent:** [`agent.md`](agent.md) § Channels, commands and actions.
7. **Remove** `jobs/heartbeat.ts`, the `jobs/dreaming.ts` stub and `deploy/chota-kiosk.desktop`.

Also open: Kid1's Sentral cookie has a login problem in the logs, not investigated (start at `/admin/sentral`); `TimeoutStopSec` in `deploy/chota.service`; issues khalido/chota-bot#1 (voice morning briefing) and khalido/chota-bot#2 (Google TV app).

## Open calls for KO

- **Weekend TV:** the kids' school columns also show on weekend and holiday mornings. Show Today instead, or leave the TV off?
- **Print cooldown:** how long, and per what? Suggested: the same sheet can't print again within 2 minutes.
- R2 backup bucket, then the four `BACKUP_S3_*` lines in the Pi's `.env`.
- In `chota.config.ts`: `walkMins` on each kid's school trip (no leave time shows without it) and a `music` block (`/api/health` shows `music: null`).
- Sentral events that name no year: which kinds go on the TV?
- TV app decisions: [`cast/docs/tv-app.md`](../cast/docs/tv-app.md) § Decisions for KO.

## Uncommitted on KO's Mac, leave alone

`src/lib/server/backup.ts`, `backup.test.ts`, `jobs/db-backup.ts` and the `BACKUP_S3_*` lines in `src/env.ts` (parked until the bucket exists). `docs/chota-overview.html` and `docs/page-watch.md` are never committed.
