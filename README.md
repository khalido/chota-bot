# Chota

_A home box + thermal printer that prints everyone in the family their own daily brief. Inspired by [thermal-printer posts on Hacker News](https://hn.algolia.com/?q=thermal+printer)._

Why: I realized we reached app overload - we wanted fewer devices at breakfast - but the modern work + school systems practically demand you to look at multiple apps before school/work. How do you ask a kid to put down their phone when they need to check 2 different school apps to figure out their timetable, a third for events, a fourth for bus and optionally a fifth for weather.

I've been building agents for work which use tools to connect to all the things and do the boring bits - so why not for home? The pictures below explain this better than all the text. The actual printouts are changing fast as I get user feedback, the below is already out of date (like most docs in the real world [until you setup proactive agentic workflows that is](https://youtu.be/eSP7PLTXNy8?si=sLe14ADCPyXy5hJO)!.

<table>
<tr>
<td width="50%"><img src="docs/images/sample-brief.webp" alt="A printed morning sheet for a made-up kid called Maya: weather, school timetable, school news, today's events, to-dos, chores, shopping, a puzzle and a fact"></td>
<td width="50%"><img src="docs/images/sample-chat.webp" alt="A made-up family group chat: a kid asks when her next volleyball game is and gets the time, court and duty; a parent sends a schedule PDF and the bot sets eight reminders"></td>
</tr>
</table>

<p align="center"><em>A made-up family. The sheet is chota's real template (<code>/print/sample</code>); the chat shows what the agent does with its tools.</em></p>

## what it does

- **daily prints** — per-person briefs Mon–Fri at 06:45, plus a whole-family weekend sheet on Friday at 18:00, fired by a cron scheduler.
- **Live dashboard** — quote clock, useful family info
- **Chat on Telegram and WhatsApp** — one agent in the family group and in each person's DMs: ask it things, add to lists, set reminders, print on demand. Voice notes work too.
- **TV board** — the living-room TV shows the morning: each kid's bus and school day, weather, the day's puzzle.
- **Tools wired in** — more to come:

| Tool                    | What it does                            |
| ----------------------- | --------------------------------------- |
| **Google Weather**      | current conditions + 48h forecast       |
| **Transport NSW**       | live bus times for the school run       |
| **Google Calendar**     | the family calendar (read-only, OAuth)  |
| **TickTick**            | shopping list + family to-do lists      |
| **NSW DoE Sentral**     | school timetable w/ classes             |
| **NSW school calendar** | term dates, holidays + development days |
| **Local surf report**   | lifeguard beach + surf conditions       |
| **Volleyball NSW**      | weekend fixtures + duty roster          |
| **TMDB**                | film & TV info                          |
| **NASA APOD**           | NASA's astronomy photo of the day       |

## hardware

- **Printer** — [MUNBYN](https://pos.munbyn.com/munbyn-direct-thermal-printer-wholesale/receipt-printer/) [ITPP098P 80mm thermal printer](https://au.munbyn.com/products/munbyn-80mm-usb-receipt-printer) with [node-thermal-printer](https://github.com/Klemen1337/node-thermal-printer).
- **Paper** — 80mm rolls, BPA and BPS free (thanks, HN, for that tip)
- **computer** — a Raspberry Pi 5 since November 2026. Before that a ThinkPad X230 running Pop!_OS, and before that a Surface Pro 5 whose LCD died (long-dead PCs revived with Linux).
  - it's amazing how old PCs can be so slow on Windows (tried a fresh Windows reinstall first) and how fast Linux is on the same hardware.

A receipt printer is fast, cheap, and the output folds into your pocket — I hadn't realised how fast and reliable a cheap one is until I actually used one. I considered my existing A4 laser (already on the network, also reliable), but A4 is too bulky and too dear for a thing you reprint every single day.

I went near-cheapest on Amazon. Fancier-looking models exist, but as best I can tell the guts all come out of the same handful of Chinese factories — I couldn't pick the print quality of the cheapest from more expensive ones. The software and drivers that ship with them vary wildly — but that stops mattering the moment you render the page yourself. The one thing that's still on you is dithering images down to black-and-white, and that's a problem computer science solved decades ago.

## how it works

Data is pulled in on a schedule - each source has a ts file that defines its schedule and the code to do the job. The fiddliest source is the kids' school timetable: there's no API, so Chota drives a headless browser through the NSW Department of Education login — SAML redirects, click-throughs and all — and scrapes the schedule.

The print path was a suprising journey leading to:

- **Plain text** — ESC/POS bytes, ASCII-only. The always-works fallback.
- **HTML → browser to take a screenshot** — the kiosk renders its _own_ `/print/<who>` page, a [headless browser](https://agent-browser.dev/) screenshots it at the printer's 576px width and passes it on for printing.
  - this is an impressively energy-inefficient way to print the page, but this is the kind of pathway AI enables, and also this kind of limited printer requires.
  - it does however mean the output is easy to customize with tailwindcss - can do anything whatsover, within the constraints of the printer.

**No AI is used in the output:** this repo was largely built _with_ AI and verified by me. Nothing on the printout is _generated by AI_. The output is formed by deterministic code using real data. The agent works _around_ the brief; it doesn't write it.

In [work AI things I build](https://khalido.dev/), now that every biz is furiously [vibe coding](https://x.com/karpathy/status/1886192184808149383), the real work is more legal - what data is accessed, how, what uses it, why and how, risks of hallucinations and out-of-order nondeterministic stuff, evals yada yada. So I applied a bit of the same process here.

### tech stack

- **frontend** — [SvelteKit](https://svelte.dev/) + Tailwind CSS
- **backend** — Drizzle + better-sqlite3 · better-auth (Google OAuth) · Vitest · LogTape · node-thermal-printer + libusb · croner
- **remote access** — over [Tailscale](https://tailscale.com/); the dashboard isn't meant for the public internet. `/admin` and every `/api/*` route are gated **deny-by-default** to the Google accounts listed in `adminEmails` (better-auth), while the kiosk pages (`/`, `/clock`, `/weather`, `/lists`, `/morning`, `/print/<who>`) stay open on the LAN by design. Google Calendar goes through [better-auth's Google OAuth](https://better-auth.com/docs/authentication/google).

## status

_December 2026, running on a Raspberry Pi 5._

**Prints** — live. Per-person briefs on weekdays at 06:45, the family weekend sheet on Fridays at 18:00, and any brief on demand from chat.

**Chat** — live on Telegram and WhatsApp: one agent with over 25 tools (calendar, lists, buses, weather and surf, school, books, films, news, saving links and photos, web search, the house speaker).

**News** — a feed reader pulls blogs, Hacker News and kids' science feeds every hour, picks what's worth reading and writes short digests the agent can open.

**Reminders** — "remind me at 4 to leave" from chat, one-off or repeating, sent back to the chat they were made in. A read-only phone page lists each person's reminders.

**Sound** — the box is a Spotify Connect speaker (Spotify's Soloist) that chat can play, pause and turn down, and it can announce things out loud.

Next:

- **A wall board** — a touch screen, a push-to-talk button and a mic, so you can talk to it.
- **A4 prints** on the home laser, both sides: a newspaper-style day for a parent, a zine for each kid.
- **Home control** — lights, aircon and announcements on every speaker in the house, through [`@khalido/home`](https://github.com/khalido/home.ts).

## run your own

1. Clone this repo and [`curios`](https://github.com/khalido/curios) side by side (`~/code/chota-bot`, `~/code/curios`). The quotes and puzzles come from `../curios/dist`.
2. `cp chota.config.example.ts chota.config.ts` and fill in your family, stops, school and `adminEmails`. Real names live only in this file.
3. `cp .env.example .env` and add the API keys for the sources you want. A source without a key is skipped.
4. `bun install`, then `bun run dev` for the dashboard at `http://localhost:8000/`.
5. For the designed print: `bun add -g agent-browser && agent-browser install` (the headless browser that screenshots `/print/<who>`).
6. Printer: any 80 mm ESC/POS printer on USB. Put its USB vendor and product IDs in the config and check with `bun scripts/printer-test.mjs visible` ([`docs/printers.md`](docs/printers.md)).
7. On the box (Linux with systemd, repo at `~/code/chota-bot`): `deploy/bootstrap.sh` installs everything and the service. [`docs/deploy.md`](docs/deploy.md) has the details.

Optional: a Telegram bot token, a WhatsApp number for the bot, and Google OAuth for the calendar and `/admin` sign-in.

## FAQ

**Why not a ios/android tablet?** You'd think a tablet is the obvious home for this. But then it's an Android or iOS app, and even in the age of AI they suck for running a real Node or Python server. You can't dodge having a real computer.

**Couldn't this run on something tiny?** It does now: a Raspberry Pi 5. It still needs a real Linux computer rather than a microcontroller, because some of my data-gathering requires headless browser automation — and so does my print path.

**Why the Vercel AI SDK?** It's provider-agnostic — Chota isn't married to one model vendor. I use Anthropic's Claude Agent SDK at work; it's genuinely powerful, but it's heavy and it ties you to Anthropic. I have also used [Gemini ADK](https://adk.dev/agents/models/google-gemini/) but I can't recommend it for small projects, they keep changing things and their docs and code aren't nimble.

For something like this, where _speed_ matters and model price and latency keep moving, I'd rather not be locked to one provider. The [Vercel AI SDK](https://ai-sdk.dev/) lets me point an agent at any model, route around a slow one, and run different agents on different models. It's what [opencode](https://opencode.ai/) is built on, which is a good sign. [Pi](https://pi.dev/) (a minimal coding agent) uses vercel, so that's a good enough recommendation. [OpenClaw](https://openclaw.ai/) is built on pi which is built on vercel so yeah, it's a good sign.

**Can I run this for my family?** Yes — though not yet as a turnkey thing. Clone the repo, point [Codex](https://openai.com/codex/) / [Claude Code](https://claude.com/product/claude-code) / [OpenCode](https://opencode.ai/) at it, and go to town. Read [`docs/deploy.md`](docs/deploy.md) for the deploy ritual and [`CLAUDE.md`](CLAUDE.md) for the code map.

It's still shaped tightly around my family's setup — I'm tempted to build a properly reusable version once the hardware choices settle. For now, treat it as a working reference.

## licence

GPL-3.0, see [`LICENSE`](LICENSE).
