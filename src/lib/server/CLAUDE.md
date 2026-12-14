# server/

Chota's backend — everything server-only. It lives under `#lib/server` (not
`src/server`) because SvelteKit's build _guarantees_ nothing here — API keys,
the auth secret, the DB, Sentral cookies — can be imported into client code; a
value import that leaks is a build error.

- `tools/` — one file per external data source (weather, bus, calendar, …). See `tools/CLAUDE.md`.
- `jobs/` — croner-scheduled jobs, auto-discovered, one file per job. See `jobs/CLAUDE.md`.
- `print/` — the daily brief → thermal-print pipeline. See `print/CLAUDE.md`.
- `agent/` — the ToolLoopAgent (one instance + per-tool wrappers). See `agent/CLAUDE.md`.
- `channels/` — the chat channel layer: router (`index.ts`: gate, per-thread queue, history, agent run) + one adapter per app (`telegram.ts`, `whatsapp.ts`). See docs/agent.md §Channels.
- `telegram/` — the Telegram rich-message reply streamer (`stream.ts`).
- `db/` — Drizzle schema + better-sqlite3 client (`data/home.db`).
- `feeds/` — the feed reader: fetch, Jev judge and the `news` query, in its own `data/feeds.db`. See docs/feeds.md.

Loose files: `config.ts` (loads the gitignored `chota.config.ts`), `chores.ts`,
`people.ts`, `school-news.ts` (which school notices and events print), `quotes.ts`, `puzzles.ts`, `auth.ts` (better-auth), `log.ts`,
`lock.ts` (`makeLock()`, a process-wide promise-chain mutex), `browser-lock.ts` (the process-wide agent-browser mutex shared by the print
screenshots and the Sentral SAML login), and
`scheduler.ts` (the `defineJob` wrapper that `jobs/` self-register through).

Tests mock logging with `vi.mock('#lib/server/log.ts', () => import('#lib/server/log.mock.ts'))`, never a hand-written partial mock.
