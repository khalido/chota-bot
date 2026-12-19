# Tools roadmap

Tools = typed TS functions in `src/lib/server/tools/<domain>.ts`. One file per data source. Each tool is a small async function returning a flat JSON-friendly object. Routes and jobs call tools directly; the agent registers a subset (weather, calendar, ticktick, `title_info` + `watch_ideas` (tmdb), `book`, volleyball, plus the AI Gateway web tools `web_search` and `web_fetch`) via thin wrappers in `src/lib/server/agent/tools/`.

## Status

### Done (live)

| Tool             | Purpose                                                                                                                                                                                                                                                                                                                                                                                                                                      | Where                  | Keys / config                                                                                     |
| ---------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------- | ------------------------------------------------------------------------------------------------- |
| `weather`        | Google Weather: current + 48h forecast + headline rules + day-blocks                                                                                                                                                                                                                                                                                                                                                                         | `tools/weather.ts`     | `GOOGLE_WEATHER_API_KEY`                                                                          |
| `bus`            | Transport NSW: next departures filtered to accepted routes                                                                                                                                                                                                                                                                                                                                                                                   | `tools/bus.ts`         | `TRANSPORT_NSW_API_KEY`; stops in `chota.config.ts`                                               |
| `calendar`       | Google Calendar (read; adds events after a parent approves, `calendar-requests.ts`) via `googleapis` + better-auth Google OAuth                                                                                                                                                                                                                                                                                                              | `tools/calendar.ts`    | Google OAuth via better-auth (sign in at /admin); calendar id in `chota.config.ts`                |
| `ticktick`       | TickTick lists (read, add, tick off) via official MCP at `https://mcp.ticktick.com`                                                                                                                                                                                                                                                                                                                                                          | `tools/ticktick.ts`    | `TICKTICK_API_KEY`; list-name map in `chota.config.ts`                                            |
| `tmdb`           | Movies/TV on `tmdb-ts`: search, one-request details (AU rating + `mature` flag, AU streaming, cast, trailer, AU cinema/digital dates), AU cinema lists, trending, recommendations. AU is the default region                                                                                                                                                                                                                                  | `tools/tmdb.ts`        | `TMDB_READ_ACCESS_TOKEN`                                                                          |
| `books`          | `lookupBook()`: Google Books → Open Library fallback (+ its reader rating); the family's library when `library.system` is set — City of Sydney only (holdings, one count across print-book records, copies at `library.branches`, its age note, via the catalogue's `GetTitlesAll` web method); one Exa search for blurb, age guide, reception. Planned source: NYT Books API (reviews, bestseller history, children's lists; 500 calls/day) | `tools/books/`         | `GOOGLE_BOOKS_API_KEY`, `EXA_API_KEY`; `LIBRARY_BARCODE` + `LIBRARY_PIN` for reserves (not built) |
| `sentral`        | NSW DoE Sentral school portal — caches per-kid timetable .ics, returns today's periods                                                                                                                                                                                                                                                                                                                                                       | `tools/sentral.ts`     | `SENTRAL_BASE_URL`, `SENTRAL_<NAME>_STUDENT_ID`, `SENTRAL_<NAME>_COOKIE` per kid                  |
| `apod`           | NASA Astronomy Picture of the Day — image + caption. **Built but not yet wired into a print section.**                                                                                                                                                                                                                                                                                                                                       | `tools/apod.ts`        | `NASA_API_KEY` (falls back to DEMO_KEY)                                                           |
| `facts` (curios) | DID YOU KNOW on the kids' sheets: one sourced fact a day from `curios/dist/facts.json` (`lib/server/facts.ts`); replaced bootprint.space on 19 Dec 2026                                                                                                                                                                                                                                                                                      | `tools/bootprint.ts`   | none                                                                                              |
| `printer`        | Send composed PNG/text to MUNBYN over USB (libusb + node-thermal-printer)                                                                                                                                                                                                                                                                                                                                                                    | `print/printer.ts`     | none (USB device — IDs vary; see `docs/printers.md`)                                              |
| `chores`         | Daily rotation lookup (lib helper, not a REST tool)                                                                                                                                                                                                                                                                                                                                                                                          | `chores.ts`            | `chota.config.ts > chores.rotation`                                                               |
| `schoolterms`    | NSW public-school calendar — term/week numbers, dev days, holiday blocks (DoE page + ICS fallback)                                                                                                                                                                                                                                                                                                                                           | `tools/schoolterms.ts` | none; division in `chota.config.ts > school`                                                      |
| `volleyball`     | Volleyball NSW fixtures — each kid's next game + duty roster from the division draw pages                                                                                                                                                                                                                                                                                                                                                    | `tools/volleyball.ts`  | none; per-kid `volleyball` block in `chota.config.ts`                                             |
| `beach`          | Randwick lifeguard surf report (surfaced via weather: WEATHER print line + full detail to the agent)                                                                                                                                                                                                                                                                                                                                         | `tools/beach.ts`       | none; `home.beach.name` in `chota.config.ts` (Randwick-council beaches)                           |

### Planned (Phase 2)

| Tool     | Purpose                                                    | Source                 | Keys / config     |
| -------- | ---------------------------------------------------------- | ---------------------- | ----------------- |
| `drive`  | Family Drive folder (read)                                 | `googleapis` Node SDK  | Same Google OAuth |
| `memory` | Read/write `data/memory/family.jsonl` (custom AI SDK tool) | `agent/memory-tool.ts` | None              |

### Phase 3 (voice, chat, polish)

| Tool         | Purpose      | Source                                                                         | Keys / config  |
| ------------ | ------------ | ------------------------------------------------------------------------------ | -------------- |
| `transcribe` | Voice → text | AI Gateway, `google/gemini-3.5-transcribe` (built 2026-10-16, `transcribe.ts`) | AI Gateway key |

## Future ideas

### ~~JustWatch~~ — superseded by TMDB

We initially built a JustWatch wrapper using their undocumented GraphQL endpoint. Replaced by TMDB which has the same JW provider data (TMDB partnership) via a stable, documented API. JustWatch tool deleted from the repo in May 2026.

### Web search (Exa or Gateway)

Lets the future agent answer "what is X?" / "find me a recipe for Y" / "what's playing this weekend?" without us hand-rolling site scrapers.

- **Option A — Exa (`exa-js`).** Semantic search-by-meaning + content extraction. `npm install exa-js`, key from https://exa.ai. Best when we want curated answers (Exa indexes high-signal sources). Reference: https://exa.ai/docs/reference/search.
- **Option B — Vercel AI Gateway web search.** Provider-agnostic web search through the Gateway we already use. Lighter setup (one key already in `.env`), less semantic depth. Reference: https://vercel.com/docs/ai-gateway/capabilities/web-search.
- **Verdict pending.** Likely B first (no new dep, native to our routing layer), upgrade to A if quality matters for kid Q&A. Decide when we wire the agent loop.
- **Also worth a look:** https://ai-sdk.dev/docs/foundations/tools#ready-to-use-tool-packages — Vercel's catalog of pre-built agent tools (search, scraping, code-exec).

### Sandboxed shell + file IO (`@vercel/sandbox`)

For when the agent wants to write and run a quick script ("compute X from this CSV", "scrape this once").

- **Tool package:** `bash-tool` from the AI SDK ecosystem — provides `bash`, `readFile`, `writeFile` tools backed by `@vercel/sandbox` (full VM isolation).
- **Why bother:** scratches the "agent writes throwaway code" itch without giving it `Bash` against the host. Plan §"Sandboxing & blast radius" calls out that pi-coding-agent is unsandboxed today; this is a way to add a sandboxed escape hatch even if the rest of the loop is unsandboxed.
- **Cost shape:** Vercel Sandbox is a paid product (per-VM-second). Fine for occasional agent tasks; would be bad if every prompt spins one up.
- **Decide when:** the moment the agent tries to do something that wants real-time computation we don't have a tool for. Until then, custom typed tools win on latency + cost.

### Sydney-family-specific (from review with OpenCode)

These came out of a "what's missing for _this_ family" pass — keep grouped because they share the morning-routine context.

- ~~**NSW school term + public holiday feed**~~ — **shipped** as `tools/schoolterms.ts` (DoE page + ICS fallback, weekly `schoolterms-refresh` job); drives the SCHOOL header's term/week and the holiday countdown.
- **Council bin-night calendar** (City of Sydney iCal feed or per-council scrape) — "green bin tonight" is real receipt content. Belongs on the _evening_ shout, not morning.
- **After-school activity gear checklist** — translates a calendar event ("swimming 4pm") into a packing list ("goggles + towel"). Mapping lives in `chota.config.ts` (`activities: { name, gear[] }[]`); tool reads calendar and joins.
- **School canteen menu** (Flexischools-style scrape per kid's school) — kills the 8am "did you order lunch?" panic. Per-kid order links if possible.
- **Opal/school transport balance** — flags "top up needed" before it becomes a meltdown. Opal API is account-bound; per-kid card balance via family Opal portal scrape.

### Other ideas (file here as they come up)

- `recipes` — search shared family recipe doc on Drive
- `notes` — agent appends to a shared notes file
- `homework` — per-kid school portal scrape (Compass / Sentral) — rare, likely high-friction

### Sentral beyond the timetable (read-only survey, 2026-10-16)

The portal is an AngularJS app over undocumented JSON at `{SENTRAL_BASE_URL}/portal/<controller>/<action>[/args]`, readable with the kid's session cookie we already keep. Our logins are **student** accounts, so parent-only endpoints (bulletin, timeline, activities) return 403. No school-calendar `.ics` exists.

| Data                                                                                                    | Endpoint                                    | Use                                                                                                    |
| ------------------------------------------------------------------------------------------------------- | ------------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| School calendar (whole term: title, times, notes, link — often a schoolbytes excursion/permission page) | `calendar/getCalendar/<year>/<term>`        | **High:** today/tomorrow line on the brief, next week on the Friday sheet, "permission note due" nudge |
| Today's timetable as the school sees it (room, teacher)                                                 | `timetable/getDailyTimetable/<studentId>`   | **High:** diff against the `.ics` for "room change / sub today" (check how they differ first)          |
| Week grid with A/B day names                                                                            | `timetable/getFullTimetable/<studentId>`    | Medium: week A/B directly                                                                              |
| Newsletters (name, date, term/week, Sway link)                                                          | `news/getNewsletters/`                      | Medium: "new newsletter" ping                                                                          |
| Unexplained absences                                                                                    | `attendance/getStudentsUnexplainedAbsences` | Medium-high: nudge a parent (only seen empty)                                                          |
| Wellbeing counts                                                                                        | `wellbeing/overview/<studentId>`            | Sensitive — never in a shared channel                                                                  |

Rules: GETs only, each confirmed read-only in the portal JS first. `news/markNewsletterAsRead/<id>` and `markHomeworkCompleted` are **GETs that change state** — never call them, never crawl unknown endpoints. A failed call can return a 200 HTML shell, so check for JSON. Calendar notes and links are school-written, untrusted text: the agent doesn't follow them on its own.

**Probe, 28 Oct 2026** (one kid's cookie, GETs only). `calendar/getCalendar/<year>/<term>` returns `events` (keyed by date: title, date, recurring) and `weeks` (per day, with `start_time`, `end_time`, `notes` and `link`). Term 4 had 87 events, school-wide: excursions, incursions, assemblies, year-group weeks (exams, work experience, camp), parent nights (information session, enrolment night, P&C). Most `link`s are schoolbytes excursion pages (permission and payment); `notes` repeat the date and a description. A multi-week event appears on every day it spans, so dedupe by `id`. `news/getNewsletters` returns six items (two per term, weeks 4 and 9): name, term, week, `upload_date`, a Sway `link`, and `read` (ours: false; leave it alone). The newsletter text lives in Sway, a JS page; not read yet.

**Probe, 3 Dec 2026** (student cookies; endpoints read in `portal-app.js` first; nothing marked read). Most of the portal's student data is `POST /portal/<controller>` with a JSON `{ action, … }` body, not GETs.

- **Daily Notices: the school news.** `POST news {action: 'getDailyNoticesByRecent', amount_of_notices: N}` returns notices with `id`, `header` (a short title, e.g. "Art Club - back next week"), `body` (HTML), `publishDate` (`DD/MM/YYYY`), `years` (`['All Years']` or `['7', '8']`), `sender`, `attachments`. A notice repeats on each day it runs, so dedupe by `id`. 15 notices covered 1–3 Dec. Ticker material: today's headers, filtered by each kid's year. Other read actions: `getDailyNoticesByFilter`, `getDailyNoticesYears`.
- **Notification feed:** `POST feed {action: 'studentNotifications', student_id, user_id}` (`user_id` from `POST user {action: 'is_authenticated'}`). Empty for one kid on 3 Dec. `feed` also has `notificationRead`, `notificationUnread`, `notificationReadAndSkipArchive`, `archiveFeedItem` and `markRead`: **never call those**.
- **Refused for students (403):** `news/getBulletin/STUDENT`, `assessments/getDueHomework/<id>`. `calendar/getTodaysEvents/<date>` returns the same school-wide calendar as `getCalendar`. `calendar/getUpcomingEvents/14` returns "No calendar found".
- One kid's cookie, written by the 08:30 refresh, was refused or redirected on every call.

**Built (18 Nov 2026):** `tools/sentral-calendar.ts` saves the term's calendar to `data/sentral/calendar.json` on each `sentral-refresh` run, with whichever kid's cookie works. Each kid's year comes from their timetable codes (`kidYear` in `sentral.ts`). The TV's School cell shows the events naming that year, three weeks ahead. Events that name no year stay off the TV.

**School news on paper (14 Dec 2026):** `school-news.ts` puts the few notices and events worth a line on each kid's sheet, and Monday's events on Friday's family sheet. After each `sentral-refresh`, Jev answers "worth a line?" once per item (`decisions/school-news.json`: question and threshold) and the answers are kept in `data/sentral/verdicts.json`. The print only reads saved files. The rules:

- An event prints the weekday before and on the day. A notice prints once, on the first morning sheet after it was posted (`sheet` in `notices.json`). Three lines a day at most, none on most days.
- A notice that says "today" is dropped once its day has passed ("tomorrow" becomes "today" on the day), so one posted after 06:45 never reaches paper. The TV still shows it.
- A notice that names the kid prints first whatever its score (unless it says "today" and that day has passed), marked "(names Kid1)". It matches the first name, so it can mean another child.
- If Jev is down, events naming the kid's year still print. A notice not judged by its morning misses the paper; the TV still shows it. Two refreshes in a row with Jev down alert.
- Only titles print or reach the TV. The saved text lists students by name, so names written like "Ana B." are taken out before it goes to Jev. A full name in a sentence isn't caught.

- Every headline is checked as it's pulled (`tools/headline.ts`): tags and links out, cut at a word past 80 characters, and junk (symbols, "null", encoded data) left out and logged. A pull that finds nothing keeps the last save; in term time it counts as a failure, so two in a row alert.

The calendar includes outings for small groups (a band playing at another year's ceremony); the `notes` say who an event is for, which is why Jev reads them. Next step: a one-line summary from the text.

For a school news watch: the calendar is the useful feed. It needs each kid's year group (not in config yet) to drop other years' events, a "seen" set by event id, and a lead time (a camp or parent night a week or two out, an excursion a few days out). The agent then picks what to send. A newsletter is just "new newsletter: <link>" until we can read Sway.

One kid's stored cookie returned 403 for both the API and the `.ics` export on 28 Oct although the 08:30 refresh had written it; the other worked. Check `sentral-refresh` for that kid before relying on it.

- `screen-time` — query router / Family Link API — probably requires Google Workspace admin, defer

## API keys checklist

Order ≈ when we'll need each. Existing keys in `.env` only need rotating if they get exposed.

- [x] `TRANSPORT_NSW_API_KEY` — set
- [x] `AI_GATEWAY_API_KEY` — set
- [x] `BETTER_AUTH_SECRET` — set by `sv create`; rotate before exposing v3 login
- [x] `GOOGLE_WEATHER_API_KEY` — set
- [x] `GOOGLE_CLIENT_ID` + `GOOGLE_CLIENT_SECRET` — set; better-auth handles the OAuth flow now (no manual `scripts/google-auth.mjs`). Sign in at /admin
- [x] `TICKTICK_API_KEY` — set; generated at TickTick → Account → MCP. Bearer token for `https://mcp.ticktick.com`
- [x] `TMDB_READ_ACCESS_TOKEN` + `TMDB_API_KEY` — set; v4 read access token is what we use (Bearer)
- [ ] `EXA_API_KEY` — exa.ai dashboard. When agent needs web search/fetch
- [ ] **Enphase** — comes with `@khalido/home`, no port or sidecar. Its gateway refused connections on 28 Oct; sort that out in `~/code/home` first
- [x] `TELEGRAM_BOT_TOKEN` — @BotFather. Live: boots the grammY bot at startup (see `docs/telegram.md`)

**Not needed:** `OPENAI_API_KEY`, `ANTHROPIC_API_KEY`, `GOOGLE_GENAI_API_KEY` — AI Gateway proxies all of them under one key.

## Conventions

- **One file per tool:** `src/lib/server/tools/<domain>.ts`. Export a single async function (`getWeather`, `getBus`).
- **Keys via `$env/static/private`** — typed and build-time-enforced. Throw clearly on missing.
- **Config (non-secret) via `chota.config.ts`** at repo root — typed loader at `src/lib/server/config.ts`, types in `src/lib/config.ts`. Stops, routes, per-kid metadata live here.
- **Native `fetch` + `URLSearchParams` + `AbortSignal.timeout()`** — no axios/got/etc.
- **Return small flat objects**, not raw API responses. The receipt-printer doesn't care about pagination metadata.
- **Fail loud, don't mock** — if an upstream is down, throw; the route turns it into a friendly "weather unavailable" rather than printing fake data.
- **No agent dependency** — tools are runtime-agnostic. The same function powers a `+server.ts` route, a `scripts/foo.mjs` smoke test, and (later) the agent loop.

## Adding a new tool — checklist

1. Create `src/lib/server/tools/<domain>.ts` with one exported function.
2. Add any required env vars to `.env`, `.env.example`, and the keys checklist above.
3. Add per-family config to `chota.config.ts` if the data depends on family details.
4. Smoke test from a route or scratch script before wiring it deeper.
5. (For agent exposure) add a thin wrapper in `src/lib/server/agent/tools/<domain>.ts` and register it in the `tools: {}` map in `src/lib/server/agent/index.ts`.
