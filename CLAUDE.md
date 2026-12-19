# Chota

Read [`docs/handover.md`](docs/handover.md) first — where things stand and what's next.

A family's home assistant: printed morning sheets, a TV board, and an agent the family messages. Runs on a Raspberry Pi 5 (`chota`, Raspberry Pi OS Lite, Debian 13) with a MUNBYN ITPP098P thermal printer over USB and a Brother A4 laser over the network. (It ran on a ThinkPad X230, `pop-os`, until November 2026; older docs still mention it.)

**Status:** live. Per-person briefs print Mon–Fri at 06:45 and a whole-family weekend sheet Friday 18:00. The agent (`ToolLoopAgent`, 30 tools, plus skills such as a tutor, and a notes folder per person) answers on Telegram and WhatsApp, voice notes included, and sets reminders; `/admin/agent` is its debug chat. The living-room TV shows a board over Cast from 07:00 to 08:30. A feed reader pulls news hourly and writes short digests. Not built: family memory, scheduled asks (a job that runs the agent), a `print` tool for the agent.

## Rules for every agent

- **Check before done:** `bun run check && bun run test && bun run lint && bun run build`. For UI, open the page and look at it.
- **Commit, push and deploy only when KO asks.** Add files by name, never `git add -A`. The Cast receiver deploys separately (`cast/README.md`).
- **The Pi:** `ssh chota` for reads only. Every write on it, and any sound or print, needs KO's OK at the time.
- **The repo is public.** Real names, school and campus names live only in `chota.config.ts`; tests and docs use `Kid1`, `Parent1`. Never print `.env` or `chota.config.ts`, or use `pgrep -fl`.
- **Sentral is read-only.** Never call `markNewsletterAsRead`, `markHomeworkCompleted`, or the feed's `notificationRead`, `notificationUnread`, `notificationReadAndSkipArchive`, `archiveFeedItem`, `markRead`.
- **Only one process polls Telegram, and only one links WhatsApp.** On the Mac, boot a build with `TELEGRAM_BOT_TOKEN= WHATSAPP_ENABLED= PORT=8123 bun build/index.js`.
- Use `bun`, never npm. Copy a live database with `sqlite3 .backup`, not `cp` (WAL is on).

## Day-to-day

```bash
bun run dev        # http://localhost:8000/  (vite.config.ts pins the port)
bun run test       # vitest --run (fast; count drifts — trust the output). Not `bun test`: that's Bun's own runner
bun run check      # svelte-check (type errors)
bun run lint       # prettier + eslint
bun run build      # adapter-node → build/index.js
```

The live app runs on the Pi: **`http://chota/`** on the LAN, or **`http://chota.<tailnet>.ts.net/`** over Tailscale. Caddy maps port 80 → the app on :8000, so there's no port to type. Deploy is manual SSH-from-Mac (`bun run deploy`) — see [`docs/deploy.md`](docs/deploy.md).

## First-time setup

1. `cp chota.config.example.ts chota.config.ts` — fill in your family details incl. `adminEmails` (the Google account[s] allowed into `/admin`). Real names live here only; never in tests/docs/code
2. `cp .env.example .env` — fill API keys (Transport NSW, Google, TickTick, etc.)
3. `bun install`
4. (Print pipeline only) `bun add -g agent-browser && agent-browser install` — downloads the bundled Chromium used to screenshot `/print/<who>` into the PNG that goes to the thermal printer
5. (Kiosk only) plug in MUNBYN, confirm USB IDs with `bun scripts/printer-test.mjs visible` — see [`docs/printers.md`](docs/printers.md)

## Stack

- **Bun** — runtime and package manager (`bun.lock`; `bunfig.toml`'s 2-day release wait is off for now, 8 Nov). Switched from Node 28 Oct 2026 after tests, build, pages and USB prints passed on the X230
- **SvelteKit 3** TS, Tailwind, adapter-node (its output runs on Bun) — UI + API in one process
- **Drizzle + better-sqlite3** at `data/home.db`
- **Better-auth** Google OAuth — powers the calendar tool AND the admin gate: `hooks.server.ts` is **deny-by-default** — `/admin` and every `/api/*` need a session whose email is in `chota.config.ts > adminEmails`, except the public `/api/auth`, `/api/health`, `/api/print`. New API routes are gated unless allow-listed. Sign-in at `/login`
- **grammY (Telegram)** — long-polling bot at `src/lib/server/channels/telegram.ts` (behind the shared channel router), chat-ID allowlisted, streams agent replies as rich messages — see [`docs/telegram.md`](docs/telegram.md)
- **Vitest** unit tests + inline-snapshot tests for print formats
- **croner** auto-discovered jobs (one file per job in `src/lib/server/jobs/`) — see [`docs/jobs.md`](docs/jobs.md)
- **node-thermal-printer + node-usb (libusb)** — see [`docs/printers.md`](docs/printers.md)
- **Vercel AI SDK + AI Gateway** — ToolLoopAgent live at `src/lib/server/agent/`; chat-debuggable at `/admin/agent` and serving Telegram. Autonomous job-driving still ahead (see [`docs/agent.md`](docs/agent.md))
- **shadcn-svelte** — UI primitives (Card, Tabs, Dialog, Sheet, Popover, Switch, Empty, Accordion, ButtonGroup, Button, Textarea, Separator) at `src/lib/components/ui/`
- **LogTape** — structured logging at `#lib/server/log.ts` — see [`docs/logging.md`](docs/logging.md)
- **Content** — quotes (literary-clock per-minute, with book and author companions), puzzles and facts (daily) live in the [`khalido/curios`](https://github.com/khalido/curios) sibling repo (cloned next to chota-bot at `~/code/curios`). chota reads `../curios/dist/*` at runtime; `deploy.sh` does `git pull` in `../curios/` on every deploy so the box's content tracks curios's main branch. No sync script, no duplicated files.

## Where things live

```
chota.config.ts          # per-family config (gitignored). Real names ONLY here.
chota.config.example.ts  # committed reference shape — uses placeholder names

src/
  routes/                # pages (/, /clock, /weather, /lists, /morning, /print, /admin, /login)
                         # /me/<who>: a person's phone page (docs/phone.md); /tv: the board's data and preview
                         # /api: health (deploy check), print, agent, admin, sentral, ticktick
                         # /admin opens on a status overview (lib/server/admin-status.ts)
                         # and has sub-routes: /admin/data (raw tool output), /admin/sentral (per-kid timetable
                         # cache + manual refresh), /admin/logs (live tail of
                         # data/logs/chota.log), /admin/jobs, /admin/print, /admin/agent
  lib/components/        # Svelte UI (Clock, Weather, Calendar, Bus, Lists, Chores, FunQuote, PrintMorning)
  lib/components/print/  # BriefSheet — the screenshot-target sheet for the printed briefs
  lib/components/ui/     # shadcn-svelte primitives (Card, Tabs, Dialog, ...)
  lib/server/
    config.ts            # loads chota.config.ts → getConfig() / findKid()
    preflight.ts         # startup presence check — required env vars + DB file
    chores.ts            # daily rotation lookup
    tools/               # weather, bus, calendar, sentral, ticktick, tmdb, apod,
                         # schoolterms (NSW term dates), volleyball (Volleyball NSW fixtures),
                         # beach (Randwick lifeguard surf report),
                         # quotes (kind-filtered random), clock-quotes (literary HH:MM)
    print/               # gather (brief) → model (sections) → renderers (BriefSheet/canvas/text) → snapshot + printer
    tv/                  # the living-room TV board: screens, Cast launch (receiver in cast/)
    decisions/           # Jev questions, criteria and thresholds as data
    decide.ts            # the one module that calls Jev
    userjobs.ts          # reminders made in chat (rows, not files; docs/jobs.md)
    alerts.ts            # one alert per problem, to the admin chat
    exa.ts               # Exa: the client, and readPage for a page's text
    speech.ts, transcribe.ts  # say it on the speaker; voice notes to text
    jobs/                # croner-scheduled jobs (auto-discovered; one file = one job)
    agent/               # ToolLoopAgent + prompts.ts + per-tool agent wrappers
    channels/            # chat channels: router (queue, history, agent run) + telegram adapter
    feeds/               # the feed reader: fetch, Jev judge, news query; its own data/feeds.db (docs/feeds.md)
    telegram/            # Telegram rich-message reply streamer
    db/                  # Drizzle schema + client
    auth.ts              # better-auth config
    home.ts              # the house via @khalido/home (AC, Cast, printer, weather): one home, booted at start; config data/home.jsonc
    browser-lock.ts      # process-wide agent-browser mutex (print screenshots + Sentral login)
    version.ts           # build commit + is-the-box-behind-origin check
    log.ts               # LogTape structured logging

devices/                 # code for hardware around the house
  pico-display/          # Pimoroni Pico Display 2.0" + Pico W (MicroPython apps, own CLAUDE.md)
drizzle-feeds/           # data/feeds.db's migrations, run when the app opens it
cast/                    # Cast TV receiver at cast.khalido.dev: own package and deploy (cast/README.md)
deploy/                  # production deploy: deploy.sh + chota.service
scripts/                 # ad-hoc / exploratory (printer-test, *-explore)
data/                    # runtime state — sqlite, logs, sentral cache. All gitignored.
                         # Vendored content (quotes + puzzles) lives in the sibling
                         # ../curios/ repo, not here.
docs/                    # plan, deploy, printers, jobs, logging, agent, tools, weather, ...
```

## Conventions

- **Don't put real family names anywhere except `chota.config.ts`.** Tests, docs, deploy scripts, comments — all use placeholders (`Kid1/Kid2/Kid3`, `Parent1/Parent2`). Real names get pulled from config at runtime.
- **New tool:** one file in `src/lib/server/tools/<domain>.ts` (the raw fetch + caching). For agent exposure, add a thin wrapper at `src/lib/server/agent/tools/<domain>.ts` and register it in `agent/index.ts > tools: { … }`.
- **New print format:** one file in `src/lib/server/print/<kind>.ts` + composer registration in `composers.ts` + button in `routes/admin/print/+page.svelte`.
- **New job:** drop a TS file in `src/lib/server/jobs/`, call `defineJob(name, cron, fn)` at module top. Auto-discovered — see [`src/lib/server/jobs/CLAUDE.md`](src/lib/server/jobs/CLAUDE.md).
- **New env var:** declare it in `src/env.ts`, import it by name from `$app/env/private`.
- **Per-family data:** add a typed field to `ChotaConfig` in `src/lib/config.ts`, fill in both `chota.config.example.ts` and your real `chota.config.ts`. No JSON files, no zod — TypeScript catches shape mismatches at compile time.
- **AI calls** through AI Gateway (one key), voice transcription included (`google/gemini-3.5-transcribe`, `src/lib/server/transcribe.ts`).
- **Auth** — Google OAuth (better-auth). Deny-by-default guard in `hooks.server.ts`: `/admin` and every `/api/*` require a session whose email is in `chota.config.ts > adminEmails` (fail-closed; sign-in at `/login`), except the deliberately-public `/api/auth`, `/api/health`, `/api/print` plus the kiosk dashboard, `/print/<who>` and the read-only `/me/<who>` phone pages (LAN-open by design). A new API route is gated unless you add it to the public allowlist.

## Where to read more

- [`docs/box.md`](docs/box.md) — the Pi 5 counter-top box: migration, screens, control deck, panel software.
- [`docs/decisions.md`](docs/decisions.md) — lasting decisions and pitfalls: what we chose, what we dropped and why. Read when something is unclear.
- [`docs/archive/`](docs/archive/) — old plans and dated notes, kept to show how chota got here. Not current.
- [`docs/deploy.md`](docs/deploy.md) — the deploy ritual + first-time bootstrap on the kiosk box.
- [`docs/jobs.md`](docs/jobs.md) — job system, cron patterns, hardening.
- [`docs/printers.md`](docs/printers.md) — thermal printer primer + per-printer USB/driver notes.
- [`docs/tools.md`](docs/tools.md) — tool roadmap (built + planned + API keys checklist).
- [`docs/weather.md`](docs/weather.md) — weather headline rules + the folded-in beach/surf report.
- [`docs/feeds.md`](docs/feeds.md) — the feed reader: AI/tech blogs, HN, Pakistan, science and kids' feeds pulled hourly, a year kept, Jev picks; the agent's `news` tool.
- [`docs/memory.md`](docs/memory.md) — family memory design: the markdown home folder (soul, memory, project folders), its tools and git sync. Not built yet.
- [`docs/agent.md`](docs/agent.md) — how the ToolLoopAgent is wired (shipped; live at `/admin/agent` + Telegram).
- [`docs/telegram.md`](docs/telegram.md) — Telegram bot: chat, streaming, voice notes, on-demand prints.
- [`docs/phone.md`](docs/phone.md) — the phone companion app: pages under `/me`, what each shows, sign-in and reach. First page built (reminders, read-only).
- [`docs/artifacts.md`](docs/artifacts.md) — idea: quick phone-friendly pages built from a chat ask, at `<word>.<domain>`. Not built.
- [`docs/frame.md`](docs/frame.md) — photo frames: a A$75 Frameo frame opened with ADB, and a Pico 2 W e-ink panel that shows a PNG chota draws. Not built.
- [`docs/spotify.md`](docs/spotify.md) — the box as a Spotify Connect speaker through Spotify Soloist; chota reads and controls it over Soloist's local WebSocket. The speaker is live on the Pi; chota's own client isn't connected yet (no `music` in config).
- [`docs/audio.md`](docs/audio.md) — the box's sound: PipeWire + WirePlumber setup, the USB speaker, how chota will play sound.
- [`docs/whatsapp.md`](docs/whatsapp.md) — WhatsApp: baileyrs as a linked device on a dedicated number, in the family group + 1-to-1. Live on the Pi (`channels/whatsapp.ts`).
- [`docs/jaldi.md`](docs/jaldi.md) — working with jaldi (KO's Mac app) over Tailscale: saved content, an MCP endpoint, pings. Agreed, not built.
- [`CHANGELOG.md`](CHANGELOG.md) — keepachangelog-style log of shipped changes; add an entry when you ship something notable.
- [`docs/logging.md`](docs/logging.md) — LogTape structured logging: design + what shipped.

## Gotchas (learned the hard way)

- **Deploy = `bun run deploy`** (SSH from the Mac over Tailscale). It runs two preflight checks — is this Mac on the tailnet, then the faster-expiring Tailscale SSH re-auth — and tells you what to approve. After it lands, `curl chota/api/health` (or `?format=json | jq .version`) shows the running commit — the proof the box rebuilt on your push. See [`docs/deploy.md`](docs/deploy.md).
- **`auth` (the Better Auth CLI, devDep) pins `better-auth` exactly** — bump both together, or the install pulls a second better-auth copy for the CLI.
- **Bun runs install scripts only for `package.json > trustedDependencies`** (`better-sqlite3`, `esbuild`, `usb`); `bun pm untrusted` lists the blocked ones (`protobufjs`, on purpose). A native addon missing from the list shows up as a load error at run time, not at install.
- **Package holds (this is the one list):** **`typescript`** 6 (7 breaks svelte-check), **`usb`** 2 (3 untested against the printer), **`prettier-plugin-svelte`** exactly 4.1.1 (4.2 adds spaces inside inline `<span>` text, visible as gaps; still so on 3 Dec), **`croner`** 11.0 (11.2 retries a slot blocked by a still-running job differently; `scheduler.test.ts` catches it, 18 Dec). Re-try on each update. Keep other deps current — Vercel-ecosystem especially (`ai`, `@ai-sdk/*`).

## UI + tooling

- **shadcn-svelte** (Nova style, neutral) over Tailwind — add primitives with `bunx shadcn-svelte@latest add <name>`, vendored into `src/lib/components/ui/`. `components.json` points the CLI at `.svelte-kit/tsconfig.json` (SvelteKit 3's `$app/tsconfig` shortcut hides the aliases from it) and uses `#lib` paths. The CLI may rewrite `tailwind-variants` to an older major in `package.json`: put it back.
- Use the official **Svelte MCP** server for Svelte 5 / SvelteKit work, and run `svelte-autofixer` on Svelte files you write until clean.
