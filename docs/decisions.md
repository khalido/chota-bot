# Decisions and pitfalls

What chota settled on, what it dropped, and what bit us. The how-to for each area is in its own doc; the history behind these is in [`archive/`](archive/).

## The product

- **The print is the product.** The family reads the morning sheet; nobody looked at the screen on the wall. New work should make a sheet better or add a print, not add a dashboard screen. (June 2026)
- **One sheet per person at 06:45, one scroll, no cuts between sections.** A section that has nothing drops out rather than printing empty. Don't add a section without removing one.
- **Physical controls over touchscreens.** For the kids: turn a dial, press a button, paper comes out.
- **Parents write the chores.** The agent formats them; it never invents busywork for kids.
- **Quiet beats chatty.** Bots that talk too much in a group get muted. Pushes stay silent when nothing changes someone's day.
- **Thermal paper fades** in months. Use BPA-free rolls, and don't build "keep this forever" features on it.

## The code

- **Keep it boring:** SvelteKit routes, typed tools, typed family config, SQLite, one file per job. No plugin system, workflow engine or agent framework until a second real user needs one.
- **Tools are plain TypeScript functions**, not MCP servers or framework objects. The same function serves a page, a job and the agent.
- **Tools fetch, composers choose, renderers draw.** The morning data stays deterministic; the model adds judgment only where it clearly helps.
- **Vercel AI SDK through AI Gateway** is the only agent runtime: one key, any model. Considered and dropped: Claude Agent SDK (one vendor), Mastra and Letta (own the loop), Mem0 and Zep (a vector or graph database to run), a coding-agent runtime (chota calls typed tools; it doesn't write code).
- **Yes/no judgments go to a decision model (Jev)**, with thresholds in a JSON file under `decisions/`. Rules first; the model only decides what code can't.
- **Family data lives in `chota.config.ts`**, typed, gitignored. No settings UI, no JSON files, no real names anywhere else.
- **Bun, not Node** (since 28 Oct 2026), and a Raspberry Pi 5, not the ThinkPad X230 (since November 2026).

## Safety

- **Deny by default.** `/admin` and every `/api/*` need a signed-in admin, except the few public routes in `hooks.server.ts`. Kiosk, print and phone pages are open on the home network on purpose.
- **Chats are allow-listed** by chat or phone id. Never rely on the model to filter strangers.
- **Forwarded content is untrusted.** A pasted email or web page can carry instructions. Use read-only tools while reading it, and confirm before writing anything from it.
- **Sentral is read-only.** Some of its calls mark things as read for the school; chota never calls them.
- **The repo is public.** Check that a doc or test uses `Kid1`, `Parent1` and made-up places before committing. Old commits are hard to clean (it took a history rewrite and a new repo in December 2026).

## Pitfalls we hit

- **A failed source looked like a quiet day.** An empty TODAY on a bad morning reads as "nothing on". Missed prints now raise an alert (`job-check`); a footer naming the failed source is still to do.
- **Untagged TickTick tasks send `tags: null`.** It broke the 4 Dec prints. Treat every outside field as possibly null.
- **A dead Sentral cookie redirects to a login page**, and a failed call can still be a 200 HTML page. Check the content, not just the status.
- **hnrss.org's filtered feeds went silent** for three days with no error. A feed that brings in nothing for a day needs a look.
- **The silent `<video>` trick froze the TV Streamer.** Use a Screen Wake Lock instead.
- **Package holds** (TypeScript 6, `usb` 2, `prettier-plugin-svelte` 4.1.1, `croner` 11.0) are listed in `CLAUDE.md`. Retry them on each update.
