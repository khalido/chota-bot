# Changelog

Notable changes to chota, following the [Keep a Changelog](https://keepachangelog.com/en/2.0.0/)
format — with one adaptation: chota deploys continuously to a single box, so
entries are grouped by **date**, not semver. When you ship something notable,
add it under `[Unreleased]`; on deploy, retitle that block with the date.

Categories: `Added` `Changed` `Fixed` `Security` `Removed` `Deprecated`.

## [Unreleased]

### Added

- **Content API:** `GET /api/content` and `/api/content/<id>` serve one person's private saves to jaldi and khalido.org, behind a bearer token, in order of last change, so a save tagged later is picked up again. Each saved link now also gets an author, site, date, kind of source, a quote from it, and suggested blog tags, from the same model call that writes its summary (docs/jaldi.md).
- **Did you know, from curios:** the kids' sheets print one sourced fact a day from `curios/dist/facts.json` (152 facts on 10 topics, AI included), in order, so none repeats until all have printed. bootprint.space and its picture option are gone.
- **Puzzles fit the receipt, with yesterday's answer:** only puzzles up to 320 characters print, one a day in turn, and under it "Last puzzle:" gives the first sentence of the previous school day's answer. Each day's puzzle is remembered (`data/puzzle-days.json`), so a curios update can't make the answer match a different question.
- **Clock popovers:** tap the author and title on `/clock` for a card on the book and the author: blurb, years, cover or photo, a "did you know" when curios has one, and a link. Tap anywhere else to go back, as before. The attribution is a little bigger.
- **Tag what you save:** "save this, tag it aside", or reply to chota's "Saved #12…" message with "tag it aside", and the tag is added to that item; "untag" removes one. Your own tags sit next to the family ones Jev picks, and search finds both.
- **Replies have context:** when you reply to an earlier message on WhatsApp or Telegram, chota sees what you replied to. In a one-to-one chat, chota's "Saved…" reply now quotes your link.
- **chota remembers each person:** in a one-to-one chat it keeps notes about you in your own folder (interests, projects, what it explained) and uses them later. Parents can read every folder on `/admin/chats`. The tool has the shape of Anthropic's memory tool and can't reach outside that person's folder.
- **Learning log:** the tutor keeps one line per topic (how far you got, even if you wandered off) and picks up from it next time. It searches once at the start of a lesson for how the topic is taught, or asks for a photo of the homework sheet.
- **Tutor:** say "teach me", "quiz me" or "help me learn" and chota tutors by asking questions, one per message, with a short progress map, and picks up where you left off days later. Our WhatsApp version of [Jane Street's Socratic tutor](https://github.com/janestreet/agent_skills/blob/master/socratic-tutor/SKILL.md). It's the first of chota's skills: instruction sets switched on for one chat (`agent/skills/`).
- **Admin, redesigned:** one bar across every admin page, with a red dot on a tab when something there needs you, built from shadcn-svelte parts.
  - **Overview** opens on what needs a parent (open alerts, calendar cards waiting for a 👍, a deploy that's behind), what runs next, how recently each source refreshed, whether WhatsApp and Telegram are connected, today's chat and AI spend, and the box.
  - **Jobs** is one table, failing first, with each job's schedule in words, its last 12 runs and **Run now** for jobs that only fetch or check.
  - **Chats** (new) shows each person's and group's conversation with chota: messages, tools used, cost.
  - **Print** has a card per person showing today's sheet, with one Print button.
  - **School** (was Sentral) shows today's periods and the school news on today's sheet.
  - **Logs** gains search and filters.
  - **Agent** can ask as a family member, to try kid mode.
  - The raw tool output moved to **Data**.
- **Kid mode:** a kid's message, in a DM or the family group, gets a short, friendly answer at their age (optional `born` year per kid in config), with web results kept family-friendly. Kids keep every tool, and anyone in the family can now change the aircon.
- **Calendar events from chat, with a parent's yes:** send chota a schedule (a PDF, a flyer, a list) or say "add swim Saturday 9am", and it checks the family calendar for clashes and events already there, then sends a card. A parent adds them with a 👍 on the card (a typed "yes" never adds: text in a forwarded file could say it). A kid's request goes to both parents on WhatsApp. Weekly patterns become one repeating event, and the same event sent twice is added once. Needs a fresh Google sign-in at `/login`, since calendar access was read-only.
- **School news on the kids' sheets:** ceremonies, camps, sign-ups and deadlines from the school's notices and calendar print under the timetable, three lines at most and only when there's something worth it. A notice that names the kid prints whatever its score. Friday's family sheet shows Monday's school events.
- **News from followed feeds:** chota pulls 24 feeds every hour (AI and tech blogs, Hacker News, Pakistan news, science, kids' science) and keeps a year of their text. Jev scores each entry "worth showing?" and tags it (science, space, kid-friendly, …). Ask in chat "what's new in AI", "any Pakistan news today" or "what has Karpathy written this year" for the best entries with links. One alert lists any feed down for two days.
- **News digests:** busy Hacker News threads (80+ comments) get a two-sentence write-up: what the article says and what the thread thinks. Kids' science stories get a short, simple version, and the AI blogs a two-line summary. The `news` tool shows the digest when there is one.
- **"Tell me more" about a news item:** chota opens the article it already stored instead of fetching the page again.
- **Hacker News reads HN's own search API:** hnrss.org's filtered feeds stopped answering on 10 Dec, so HN brought in nothing until 13 Dec. A story whose article can't be read gets no digest.
- **Saved links:** a page that turns out to be a bot check is refused rather than saved.
- **Weekly notes on the kids' briefs:** `printNotes` in config puts a box at the top of each kid's morning sheet on a chosen weekday, a big headline with a box to tick, then one line a week in turn (a Wednesday "call your cousin" first). Emoji print in black and white.
- **TV board:** the living-room TV shows a daily briefing through chota's own Cast receiver: the day's events and times, clock, weather with a sky that matches it, buses, chores, and school hours or the day's quote. From 18:00 it shows tomorrow. It turns on at 07:00, updates every minute, and leaves a TV that's playing something else alone. Ask in chat to show the week or the house, put up a list, note or photo for two hours, or turn it off. The remote's Home and other buttons work as usual, and leaving the board ends the cast.

### Fixed

- **Gemini models could not run chota's agent:** the memory tool's `view_range` used a tuple schema that Gemini rejects, failing every chat. It's a plain array now, and a test stops any agent tool using `z.tuple`.
- **An empty TickTick to-do printed as a row of bells and nothing else.** The sheets now skip to-dos with no title.
- **Names printed twice on the sheets.** "Kid1 swim (KID1)" now reads "Swim (KID1)": a name the tag already shows comes off the front of an event or to-do.
- **Telegram allowlist (live 10 Nov):** only the exact `/start` command is answered for a chat that isn't on the list; everything else from that chat is dropped.
- **Tomorrow's weather:** the forecast now covers the full 48 hours. Google sends 24 hours a page and only the first page was read, so a morning brief judged tomorrow on its first few hours.
- **A stuck printer no longer blocks later prints:** every USB transfer has a time limit, so a printer that stops taking data fails that print instead of holding the printer for good.
- **Deploys:** a config-only change now rebuilds; the new build is made beside the running one and swapped in at the restart, and the old one is put back if the new one doesn't start; the database is snapshotted before any schema change and a failed schema push stops the deploy before the restart; a run that failed part-way redoes its steps when run again; `bun run deploy <sha>` rolls back; the deploy checks the box is running the commit it built.
- **A failed reply says what it had already done.** If chota added to a list or started music before something went wrong, it says so and no longer tells you to ask again.
- **A stuck reply ends after 4 minutes** and no longer blocks that chat.
- **Untagged group messages can only touch the lists.** chota no longer has web, music, saving or speaking available on a message nobody addressed to it.
- **Admin sign-in works on every name the box answers to** under SvelteKit 3 (it returned 404 on all but one).
- **A broken brief page is no longer printed.** The screenshot checks it captured the brief; if not, the plain sheet prints and an alert says so. An alert whose send failed is sent again.
- **Friday's weekend sheet shows the calendar as it is at 18:00,** not as it was at 06:45: the calendar is cached for 20 minutes, not all day.
- **Lists:** adding an item can no longer add it twice after a timeout, and lists recover on their own after a failed start.

### Changed

- **SvelteKit 3:** the app runs on SvelteKit 3.1 and adapter-node 6, with every package updated (`typescript` stays on 6, `usb` on 2). The box needs `PROTOCOL_HEADER=x-forwarded-proto` in `.env`, or form posts through Caddy are refused.

### Added

- **Reminders.** "Remind me at 4 to leave", "in 20 minutes", "every weekday at 7:15": chota sends the message at that time, in the chat where you asked. Ask it to list, move, pause or remove them. Anyone can set one for themselves; only a parent for someone else, or a repeating one for everyone.
- **A phone page per person** at `/me/<name>`: your reminders, soonest first. Read-only, home network and Tailscale only.

- **Announcements talk over the music.** A regular announcement turns the music down while chota speaks and puts it back; one marked important pauses it.
- **The house speaker runs on `@khalido/home`.** chota's own Spotify speaker code is replaced by the library's. chota now knows when the family's music is on a phone or another speaker and leaves it alone.
- **Printer check:** every 15 minutes chota asks the thermal printer how it is and sends an alert when it can't print (not connected, cover open, paper out, an error), then "working again" once it can. No paper used.
- **Spotify speaker:** the box can be a Spotify Connect speaker through Spotify Soloist; chota knows what's playing and can pause, skip, set the volume (held to `music.maxVolume`), play a favourite or a link, and pause the music for an announcement. New `music` config, `music_now` / `music_control` / `music_play` tools, a `music` line in `/api/health`, and Soloist units in `deploy/`. Not yet installed on the Pi (`docs/spotify.md`).
- **Full chat history:** every message, tool call and result is kept, with each run's model, tokens and cost on its reply. What the agent sees stays the last 50 messages; a run with no text shows as a short note of its tools.
- **Save and find things:** send chota a link (or a photo, voice note or PDF with "save this") and it keeps it with a title, summary, the full text and tags; "that article I saved about…" finds it. A vision model reads photos and scanned PDFs; Jev picks the tags (`decisions/content-tags.json`). Saved in a direct message it's private to the sender; in a group it's the family's, and group answers never show anyone's private items. New `content` table.
- **Music by name:** "play Kiss from a Rose" searches Spotify's catalogue and plays the best match on the house speaker, naming the alternatives. Favourites and links still work.
- **chota speaks:** `speak()` turns text into speech through AI Gateway (model, voice and style in `chota.config.ts > speech`), plays a chime and the clip on the box's speaker at chota's own volume, and pauses Spotify around it. The `announce` tool lets a parent ask chota to say something in the house. Quiet hours, an hourly cap and an announcer list apply.
- **X links save:** a forwarded X post is read through the X API (`tools/x.ts`, the official XDK on an app bearer, `X_BEARER_TOKEN`): the full post, an X Article's text, and the page it links to. One post saved under another link (twitter.com, `?s=20`) is the same save. About $0.005–0.015 a link; every call logs its cost. `tools/x.ts` also has `searchPosts`, not yet an agent tool.
- **Telegram takes photos, voice notes and documents**, and WhatsApp takes documents; a PDF's text goes to the agent.
- **Agent turns:** a 20-step cap with a last step that must answer; failure messages that say whether to ask again or tell a parent.

### Changed

- **Shared helpers:** calendar-day arithmetic (`ymdAddDays`, `ymdDiffDays`, `sydneyYMDOffset`) and `SYDNEY_TZ` live in `$lib/time`, so "tomorrow" no longer adds 24 hours (wrong late on a DST day). Tool fetches go through `tools/http.ts` (`fetchJson`/`fetchText`: one timeout and one error shape, with the service's own message). `errorMessage` moved to `$lib/utils` for pages too; `getFamily()` in config; one test log mock (`log.mock.ts`).
- **WhatsApp says why it's down:** the connection has explicit states (`channels/whatsapp-conn.ts`), so a send while logged out, replaced or banned says so instead of "not connected".
- **One chat per person:** a family member's WhatsApp and Telegram DMs are now one conversation (Telegram once their id is in `chota.config.ts`); each group keeps its own. The first deploy started chat history fresh, with the old messages in `data/chat_message-before-sessions.sql`.
- **A new soul:** short behaviour rules in `soul.example.md`, in place of the butler paragraph.
- **WAL on `home.db`:** reads carry on during a write. Copy the live database with `sqlite3 .backup`, not `cp`.

- **Runs on Bun:** Bun replaces Node and npm as runtime and package manager (`bun.lock`, `bunfig.toml` with a 2-day minimum release age, `trustedDependencies`). `deploy.sh`, `bootstrap.sh` and `chota.service` use `~/.bun/bin/bun`; the Pi needs no Node. Tested on the X230: install, tests, build, pages, text and image prints over USB.

### Added

- **Movies, shows and books in chat:** `title_info` (AU rating with a mature flag, where it streams in Australia, cinema dates, trailer), `watch_ideas` (trending, in cinemas, coming soon, "something like X") and `book` (what it's about, reader age, reception, and whether the City of Sydney Library has a copy on the shelf near us). TMDB now runs on `tmdb-ts`; books combine Google Books, Open Library, the library catalogue and one Exa search.
- **Family-group replies stay short:** turns from a group carry a hint to answer in 1–3 lines a 10-year-old follows.
- **Job run history in the DB:** every fire goes to a `job_run` table (30 days), so `/admin/jobs` and `/api/health` keep it across deploys.
- **Missed-print alerts:** `job-check` alerts when the 06:45 or Friday 18:00 print's slot passed with no run (box off, restarting, or cut off mid-run).
- **Group follow-ups:** an untagged group message that follows up on the bot's last reply ("what else can you tell me about this book?") now gets an answer. Jev sees the bot's own lines in its context and has a `follow_up` choice, answered at 0.85.
- **Run timeout:** each job run is capped at 10 min, so a hung print fails and alerts instead of blocking the job.
- **Group triage with Jev:** an untagged WhatsApp group message gets one decision-model judgment (shopping item / family to-do / watch / done / question / none; `decisions/group-triage.json`, every verdict in a new `decision` table). A list item runs a quiet agent turn that answers with a reaction only. Untagged photos pass a cheap vision check first.
- **Photos and voice notes:** photos reach the agent as images (flyers → a dated Family reminder with the details); voice notes are transcribed by Gemini through the Gateway and handled like typed text. Files are kept under `data/files/<chat>/`.
- **Family roles:** `family[].role` (`parent` / `kid`), shown to the agent.

- **WhatsApp channel** (`channels/whatsapp.ts`, baileyrs): the same agent answers DMs and @mentions in the family group, for family members with a number in config. Replies quote the message in groups, links become footnotes, and a reaction tracks the work (🤔, then each tool's emoji). Pairing by code sent as an alert; reconnects with backoff. On where `WHATSAPP_ENABLED=true`.
- **TickTick assignees and sections:** `ticktick_add` assigns to a family member (by their TickTick email, default the sender) and files into a list section; reads show both. Every history line now names its sender.
- **Person config:** `family[]` holds `email`, `whatsapp`, `telegram` per person; `/start` shows your Telegram user id.

- **WhatsApp spike** (`scripts/whatsapp-spike.mjs`, baileyrs): links the bot number by pairing code, sends, echoes, detects group @mentions, reads contact cards. Findings in `docs/whatsapp.md` §Spike findings. Config: `family[].whatsapp` / `email`, `whatsapp.botNumber`.

- **Alerts:** `$lib/server/alerts.ts` (`raiseAlert` / `clearAlert`) with an `alert` table. A failed job messages the notify chats on Telegram once, repeats only after 12h, and sends "working again" when it recovers; silent during `alerts.quietHours`; deploys don't resend. `/admin/jobs` lists alerts and can send a test one. Frequent refreshes alert after 3 failures in a row.

- **Agent tools: `bus`, `chores`, `ticktick_add`.** Next live departures for the kids' trips; whose chore it is on a day; add an item to a family list, with a due date for the buying list ("Kid1 shoes, mid-November"). `addToList` was sending TickTick the wrong shape and had never worked — fixed. The list read now shows due dates.
- **Calendar search finds more.** Uses Google Calendar's own search (title, place and notes, so "Opera House" matches the venue), up to a year ahead or back (`past`), with several wordings at once ("dinner", "restaurant"). Events now carry an ISO date, weekday and location; results cap at 15.
- **Agent tools: `school_day`, `school_dates`.** A kid's timetable for a day (with why there's none: weekend, holidays, pupil-free), and the school calendar spelled out: term and week now, last day of term and days to go, the next holidays' first and last day, when school is back (next year's Term 1 late in the year), pupil-free days.
- **House TTL cache** (`$lib/server/cache.ts`, `withTtl` on lru-cache): school terms and the beach report use it — de-duplicated fetches, the last good value on a failed refetch, and an `asOf` on every value.
- **Longer conversation memory:** the agent now sees the last 50 messages of a chat (was 12).
- **Replies can use short bullet lists** for sets of things (lists, events, buses).
- **Dashboard: auto-refresh + idle→clock screensaver moved into the layout**, so
  every kiosk page (`/`, `/weather`, `/lists`, `/morning`) stays fresh and falls
  back to the ambient clock when idle — previously only the home page did, so a
  kiosk parked on `/weather` or `/lists` froze and never screensavered. `/morning`
  added to the nav (was URL-only), and the nav scrolls on narrow phones.
- New favicon (retired the stock Svelte logo — a little thermal-receipt mark).
- **`/api/health` now reports the running build commit** (from the build-time
  `buildCommit`, no more git shell-out) plus a **DB liveness probe**
  (`SELECT 1`). `curl pop-os/api/health?format=json | jq .version` after a
  deploy is the proof the box rebuilt + restarted on your commit; `status` goes
  `down` if the sqlite file is unreachable.
- `beach` tool — parses the Randwick City Council lifeguard feed for the
  configured beach (`home.beach.name`, Maroubra) into a surf report (summary,
  water temp, wave height, rips, bluebottles, status). Surfaced through
  **weather** (sky + sea), not as its own thing: a one-line summary sits in the
  WEATHER section of **every morning** print, the agent's weather tool returns
  the **full** report (so it can answer "how cold's the water?" / "any
  bluebottles?"), and the existing `weather-refresh` job (every 30 min) warms
  the beach cache on the same tick. No separate section or job.
- Home location coordinates set to the real suburb (was a CBD placeholder) —
  accurate weather.
- `volleyball-refresh` job (Fridays 06:30 + 17:30) — force-refreshes the
  fixture + standings caches right before the morning briefs and the
  Friday-evening weekend sheet, so Sunday's game info prints from a
  minutes-old draw.

- `volleyball` agent tool — ask Chota (Telegram or `/admin/agent`) "what's on
  the volleyball this weekend" / "does anyone have duty". Marked authoritative
  over hand-typed calendar volleyball entries (tool description + a system-
  prompt rule), so the agent doesn't answer from a stale calendar event.
- Opponent ladder position on volleyball fixtures — the print and the agent
  now show "vs BLACKTOWN (#3 of 14, 21pts)", parsed from the division's
  pointscore page (URL derived from the draw URL, cached 6h).
- Group-chat readiness: in group chats each stored user turn is prefixed with
  the sender's first name; `docs/telegram.md` gained a family-group checklist
  (negative chat ID → allowlist, keep BotFather privacy mode ON).
- Dollar cost (`cost_usd` from the AI Gateway's per-step metadata) on every
  `agent.run` wide event; swapped off v7-deprecated `totalUsage`.
- Volleyball NSW fixtures tool (`tools/volleyball.ts`) — scrapes each kid's
  division draw on volleyballnsw.com.au for the next round's game **and duty
  roster**; per-kid `volleyball: { team, division, draw }` config. Fixtures
  show on the Friday-evening family sheet (VOLLEYBALL section) and each kid's
  Friday WEEKEND section.
- `/login` page + `adminEmails` config — Google sign-in screen for the admin
  gate below.
- `CHANGELOG.md` (this file) + preflight warning when `adminEmails` is unset.

### Changed

- **Channels boot before jobs**, so a job failing at startup has an alert channel to send on. `chota.service` sets `TZ=Australia/Sydney` (a fresh Pi OS box may be on UTC); needs the usual `cp` + `daemon-reload` to take effect.

- **Channel layer** (`src/lib/server/channels/`): one router for every chat app — gate, per-thread queue, history, agent run — with Telegram as the first adapter (`telegram/bot.ts` → `channels/telegram.ts`). Chats now run in parallel; messages sent while the bot is answering become one follow-up turn. History moves to `tg:<id>` thread keys at boot. Config `channels: { default, fallback }`; alerts try the fallback when the default fails.

- **Agent model → `deepseek/deepseek-v4.1-flash-fast`** (from Gemini 3.5 Flash), with web search and page reading moved to AI Gateway's own tools: `web_search` (Exa) and `web_fetch` (Browserbase Fetch, new). Replies with a tool call went from ~6–7s to ~1.3s. `@ai-sdk/google` removed.
- **Jobs fail honestly:** `morning-print`, `weekend-print` and `sentral-refresh` try every recipient, then fail naming who didn't print (they used to report ok). Heartbeat and bus-refresh no longer log every ok run.
- **Telegram streaming:** draft updates every 300ms (was 1.2s) and no longer block reading the model's stream, so fast replies visibly stream.
- **Calendar locations have a Google Maps link** the agent gives when asked (the Calendar API doesn't return the app's place link; WhatsApp can't render short links, so it isn't shown by default).
- **`ticktick_done`:** tick items off a family list by title ("got the milk"). Matching is in code: an exact title, else a single partial match; several matches or none are reported back, never guessed.
- **Buying list retired:** bigger purchases are a section of the Family list.
- **Watch list from a link:** send a link about a show and the agent reads it and adds the show to Watch with a 1–2 line note and the link. `ticktick_add` takes a `note`; reads return notes (except the notes list's bodies).
- **Deps:** in-range catch-up (`ai` 7.0.142, `better-auth` + `auth` 1.7.10, `vitest` 5.0.5).
- **iCal parsing via node-ical.** One shared `ics.ts` wraps node-ical for
  both feeds (NSW school terms, Sentral timetables), replacing two
  hand-written parsers. Output checked identical on the real feeds; Sentral
  now handles `TZID` times instead of throwing.

- **Dependency catch-up (2026-10-15).** In-range bumps across the board (`ai`
  7.0.140, `@ai-sdk/*`, Svelte 5.57.2, Vite 8.3.4, drizzle, LogTape 2.4) plus
  majors: better-auth 1.7 (calendar's `getAccessToken` now passes the account
  row id), googleapis 186, vitest 5, better-sqlite3 13. The
  deprecated `@better-auth/cli` is replaced by `auth`, which removes the
  `@better-auth/core` override. `allowScripts` added for npm 11's install-script
  gate. SvelteKit 3 deferred.

- **Deploy preflight now runs two explicit Tailscale checks** with clear, distinct
  messages: (1) is this Mac on the tailnet (`tailscale status`) → "run tailscale
  up"; (2) is Tailscale SSH still authenticated (the faster-expiring check) →
  opens the approval page and waits a bounded 120s, then continues automatically
  or tells you to re-run. Replaces the single opaque probe that stalled this week.
- Packages: in-range bumps — SvelteKit 2.70, Svelte 5.56.7, Tailwind 4.3.3,
  `ai` 7.0.32, grammY 1.45.1, lucide 1.25.0, eslint/typescript-eslint patches.
- grammY 1.44 → 1.45 (Bot API 10.2; no code changes needed) and narrowed long
  polling to `allowed_updates: ['message', 'callback_query']`. Researched the
  1.45/10.2 surface — group-chat patterns (mention gate, ephemeral replies,
  reactions-as-status), voice pipeline, and plugins-to-skip are written up in
  `docs/telegram.md > grammY notes`.
- **Weekend family print moved to Friday 18:00** (was Sat+Sun 06:45) — one
  sheet to plan the weekend before it starts: THIS WEEKEND calendar,
  volleyball games + duties, chores, shopping, puzzle tail.
- `sentral-refresh` now refreshes kids **one at a time** with a 3s gap (was
  parallel) — concurrent SAML re-logins were clobbering the shared browser.
- Packages: AI SDK majors (`ai` 7, `@ai-sdk/svelte` 5, `@ai-sdk/google` 4 —
  no code changes needed), prettier 3.9 reformat, eslint-plugin-svelte 3.20
  rule fixes. Held back: `typescript` 7 (breaks svelte-check),
  `usb` 3 (untested against the printer).

### Fixed

- The dashboard's brief preview picked today or tomorrow by the browser's clock, not Sydney's.

- WhatsApp: a dev reload opened a second socket on the same login, and the two knocked each other off every few seconds (a reply was lost). Channels now stop before booting again, and a `440 Connection replaced` stops reconnecting and alerts instead of fighting.
- `/admin/jobs` showed RUNNING on every job (croner's `isRunning()` means scheduled; `isBusy()` means running).

- **No stale print after the box wakes up.** croner fires any overdue run the
  moment a suspended box wakes, so a laptop shut for weeks printed a morning
  brief when opened. The scheduler now skips any fire more than 10 minutes
  late and records it as `skipped` in `/admin/jobs`.

- Cache staleness guards on `weather.ts` (>3h) and `bus.ts` (>1h): if a
  refresh job has been failing for hours, a read re-fetches instead of serving
  an ancient forecast / stale bus times, degrading to "unavailable" if that
  also fails. Pure safety net — the refresh jobs keep caches far inside the
  window, so healthy operation adds zero API calls. Screenshot timeout 30→35s
  for headroom on the slow box.
- Documentation refresh: root `CLAUDE.md` (deny-by-default auth wording,
  `/login` + `telegram/` in the tree, a Gotchas block, trimmed sv-create
  boilerplate), the print/agent/server sub-`CLAUDE.md` files, and
  `docs/{weather,deploy,agent,jobs}.md` brought in line with everything
  shipped this session (beach-in-weather, Friday weekend print, `ai` v7).
- `/weather` no longer crashes the fullscreen kiosk onto SvelteKit's unstyled
  default error page when the weather cache is cold — it degrades to a styled
  "Weather unavailable" state. Added a dark-aware `+error.svelte` so any loader
  throw (or a 404) shows a proper Chota page, not the bare fallback.
- Pre-ship review pass (ko-review + multi-agent code review) fixes: weekend
  family sheet no longer falls back to Friday's events labelled TODAY when
  the weekend calendar is empty; the auth guard is deny-by-default (all
  `/api/*` gated except auth/health/print, so new endpoints are born
  protected); duty-equals-playing dedup moved into the volleyball tool (the
  agent no longer reports a phantom duty shift); `weekendDates` DST-safe on
  the October spring-forward weekend; one `isAdminEmail()` helper (redirect-
  loop-proof); volleyball fetches parallelized on the print hot path;
  volleyball times match the house compact style ("8am").

- Process-wide `withBrowser()` mutex (`$lib/server/browser-lock.ts`) shared by
  the print screenshot path and the Sentral SAML login — an on-demand Telegram
  `/print` can no longer collide with a live cookie refresh.
- `@better-auth/core` override bumped in lockstep with `better-auth` (a lagged
  pin broke the production build with a missing-export error).

### Security

- **`/admin` + the sensitive APIs are now gated** (`/api/agent`, `/api/admin`,
  `/api/sentral`, `/api/ticktick`): the `hooks.server.ts` guard requires a
  better-auth session whose email is in `chota.config.ts > adminEmails`,
  failing closed when the list is empty. Previously the agent chat endpoint —
  token spend + calendar/TickTick tool access — was open to the whole LAN.
- Email+password self-serve sign-up disabled (`disableSignUp`); Google OAuth
  is the way in. Agent chat requests capped at 100 messages.

## 2026-06 — Telegram + agent

- grammY Telegram bot: allowlisted chat, streamed agent replies (rich-message
  drafts with a thinking block), `/print [who]` with recipient keyboard, chat
  history in `chat_message`. ToolLoopAgent (Vercel AI SDK) with weather /
  calendar / ticktick / tmdb / search tools, debuggable at `/admin/agent`.
- `schoolterms` tool (NSW DoE term dates + dev days) with weekly refresh job.

## 2026-05 — Phase 1 on the X230

- SP5's LCD died; kiosk moved to a ThinkPad X230 (Pop!_OS 24.04), deploy
  pipeline unchanged. LogTape structured logging (file + journald + PostHog),
  jobs system hardening, admin sub-pages (sentral / jobs / print / logs).

## Earlier

- Phase 1: SvelteKit dashboard (clock, weather, calendar, buses, lists,
  chores), morning + evening print pipeline (BriefSheet screenshot → MUNBYN
  thermal printer, canvas fallback), croner job scheduler, Sentral timetable
  scrape with SAML self-heal, TickTick lists, Google Calendar via better-auth.
