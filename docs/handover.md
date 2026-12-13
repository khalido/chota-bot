# Handover — 2026-12-10

Read `CLAUDE.md` first, then this. The next stretch of work is open-ended improvement by another agent (Gemini in Antigravity). Everything below is safe to start from a fresh checkout of `main`.

## In progress: the feed reader (started 9 Dec, live 10 Dec)

KO approved the plan in [`docs/feeds.md`](feeds.md); it is the spec. Build it in this order and tick each step here as it lands, so whoever picks this up (Claude or Gemini in Antigravity) knows where it stopped:

- [x] `feedsmith` added; `feeds` list typed in `src/lib/config.ts` and filled in `chota.config.example.ts` (real list goes in KO's `chota.config.ts`)
- [x] `src/lib/server/feeds/schema.ts` + a separate `data/feeds.db` (migrations in `drizzle-feeds/`, run on open)
- [x] shared `makeLock()` (from `browser-lock.ts`) and `withFeeds()`
- [x] `src/lib/server/feeds/{parse,sync}.ts` + job `feed-refresh` (hourly), with fixture tests
- [x] `src/lib/server/feeds/judge.ts` + `decisions/feed-pick.json` + job `feed-judge` (:10 past), with `decide` mocked in tests
- [x] agent tool `news` (`agent/tools/news.ts`, registered in `agent/index.ts`)
- [x] Gemini review of the diff, then `/ko-review`, then a local run against the real feeds (all findings fixed; 23 of 24 real feeds fetched, Jev judged 40 in 9 s)
- [x] KO's 24 feeds in `chota.config.ts`; deployed `f2ea2ef` on 10 Dec. First runs: 588 entries from 24 feeds in 6 s, Jev judged 150 in 37 s
- [x] Digests (`feeds/digest.ts`, `feeds/web.ts` for HN and Exa, job `feed-digest` at :20, recipes in the job file): built and tried on a copy of the box's data. HN feed switched to `best?comments=80` in both configs
- [x] Deployed `233edec` on 10 Dec. First `feed-digest` run: 20 made (7 hn, 10 kids, 3 brief), 0 failed, 32 s. By 13 Dec: 183 made, 5 skipped, 0 failed
- [x] 13 Dec: one Exa page reader (`exa.ts > readPage`) for saved links and digests; fixes from a Gemini review (replies capped at 3 a comment, outages handled per recipe)
- [x] 13 Dec: an HN story whose article can't be read gets no digest; `news` opens a stored article ("tell me more about the second one"); HN comes from its own search API, since hnrss.org's filtered feeds stopped answering on 10 Dec
- [ ] KO's next two picks, in order: the weekly kids' science A4, then KO's A4 morning brief. Plan in `docs/feeds.md` § Next
- [ ] `ko` on the Pi as an agent tool for occasional asks only (flights, polymarket, papers, yt, reddit, x, HN search), once KO has finished improving it. Frequent work stays in chota's TS
- [ ] `tools/wikipedia.ts` (daily featured content), after the reader works

Fetch and judge stay two jobs on purpose: KO wants to iterate on judging without touching fetching. Reference code: `~/code/jaldi/jaldi-agent/src/feeds/feeds.ts`. Nothing is committed until KO asks.

Also on 9 Dec: `uv` is installed on the Pi (`~/.local/bin`, login shells only). kotools has an uncommitted `[commands] only` allowlist (in `~/code/kotools`) for the Pi's read-only `ko` commands; installing `ko` on the Pi and a `ko` agent tool come after the feed reader.

## The box, 7 Dec

- **Pi 5 `chota` runs `b78fbbc`**, `db: ok`. `curl chota/api/health?format=json` shows the commit and every job's last run.
- **Prints:** the 06:45 weekday briefs printed today. On 4 Dec they and the Friday weekend sheet failed: TickTick sends `tags: null` for untagged tasks. Fixed in `b78fbbc` (`people.ts > parseTaskPeople` takes null).
- **TV (Living Room, Cast receiver at cast.khalido.dev):** the morning board shows 07:00–08:30 on school days, refreshed every minute by `tv-refresh`; it leaves a TV playing something else alone. Then the Today screen. Design and protocol: `cast/README.md`, `cast/docs/handover.md`, `cast/docs/morning-ideas.md`.
- **Morning board (`src/lib/server/tv/screens.ts`):** clock, weather with a Lucide icon and a "rain today" line, a column per kid (leave time for their bus, "Leave now" held 5 minutes, school hours, school dates, chores), the daily puzzle, and a news-style ticker of each kid's Sentral Daily Notices. The bus banner shows only on school mornings until first period.
- **Sentral notices:** `data/sentral/notices.json` is written by `sentral-refresh` (06:30, 07:30, 08:30, 17:30 weekdays); `tools/sentral-notices.ts`.
- **Errors since 4 Dec:** only two one-off `bus-refresh` failures, each recovered next run.

## Good next work

Pick from these; each is self-contained. Discuss anything design-shaped with KO before building.

1. **Dedupe `dailyPuzzle`** in `tv/screens.ts` with `pickDaily` in `print/brief.ts`: one helper both import (the log wording in `brief.ts` is print-specific, so lift it into a parameter).
2. **Agent checks:** about 10 example asks run against the real model, then merge tools by intent (the three TickTick tools into `lists`, the three music tools into `music`, the two school tools into `school`) and trim `agent/prompts.ts`. Check every later change against the asks.
3. **TV board ideas not built:** status pills on Home, sunrise and sunset, a 7-day forecast. Preview receiver changes locally (`cd cast && bunx vite`) before deploying.
4. **From the 10 Nov review:** a cooldown on public `POST /api/print`; `TimeoutStopSec` in `deploy/chota.service`; one result shape for every tool; saved photos and voice notes aren't deduplicated on retry.
5. **Kid1's Sentral cookie:** a login problem seen in the logs, not investigated. Check `/admin/sentral` and the `sentral` log lines first.
6. Issues: voice morning briefing (khalido/chota-bot#1), Google TV app (khalido/chota-bot#2).

## Waiting on KO

- TV app decisions in `cast/docs/tv-app.md` § Open decisions.
- R2 backup bucket, then the four `BACKUP_S3_*` lines in the Pi's `.env`.
- `walkMins` on each kid's school trip in `chota.config.ts`; a kid's column shows no leave time until it is set.
- `music` block in `chota.config.ts`; `/api/health` shows `music: null` until then.
- Sentral events naming no year: which kinds go on the TV.

## Uncommitted on KO's Mac — leave alone

`src/lib/server/backup.ts`, `backup.test.ts`, `jobs/db-backup.ts` and the `BACKUP_S3_*` lines in `src/env.ts` (parked R2 backup, waiting on the bucket). `docs/chota-overview.html` and `docs/page-watch.md` are never committed.

## Package holds

TypeScript 6 (7 breaks svelte-check), `usb` 2, `prettier-plugin-svelte` exactly 4.1.1 (4.2 adds spaces inside inline `<span>` text), `@oxidezap/baileyrs` 0.3 (WhatsApp; 0.4 untested). `auth` pins `better-auth`: bump both together. Keep everything else current.

## Rules

- **Check before done:** `bun run check && bun run test && bun run lint && bun run build`. For UI, open the page and look at it.
- **Commit, push and deploy only when KO asks.** Add files by name, never `git add -A`. Deploy is `bun run deploy` from the Mac; then `curl chota/api/health?format=json` shows the running commit. The Cast receiver deploys separately (`cast/README.md`).
- **The Pi:** `ssh chota` for reads only. Every write on it needs KO's OK at the time. Any sound or print needs his OK.
- **The repo is public.** Real names, school and campus names live only in `chota.config.ts`; tests and docs use `Kid1`, `Parent1`. Never print `.env` or use `pgrep -fl`.
- **Sentral is read-only.** Never call `markNewsletterAsRead`, `markHomeworkCompleted`, or the feed's `notificationRead`, `notificationUnread`, `notificationReadAndSkipArchive`, `archiveFeedItem`, `markRead`.
- **Only one process polls Telegram.** On the Mac, boot a build with `TELEGRAM_BOT_TOKEN= WHATSAPP_ENABLED= PORT=8123 bun build/index.js`.
- Use `bun`, never npm. Copy the live database with `sqlite3 .backup`, not `cp` (WAL is on).
