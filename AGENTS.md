# AGENTS.md

Repo facts, conventions and the code map live in [`CLAUDE.md`](CLAUDE.md) — read it first, then [`docs/handover.md`](docs/handover.md) for where things stand. The rules every agent follows are in `CLAUDE.md` § Rules for every agent. This file only adds what an agent running unattended in CI needs.

## In CI

The CI agent has no printer, no kiosk, no `.env` and no `chota.config.ts`. Stand up a throwaway config before the checks — they fail without it, because `src/lib/server/config.ts` imports the gitignored `chota.config.ts` directly and the SQLite path needs a real directory:

```bash
cp chota.config.example.ts chota.config.ts
cp .env.example .env # then set BETTER_AUTH_SECRET to any 32+ char string
mkdir -p data        # DATABASE_URL=data/home.db lives here
```

- **Verify with:** `bun install --frozen-lockfile && bun run check && bun run test && bun run lint && bun run build` (`bun run test`, not `bun test`). All must pass; `check` and `test` alone won't catch a broken production build.
- **The build is the real gate.** `auth` (the Better Auth CLI) pins `better-auth` exactly — bump both together, or a second better-auth copy lands and fails only at build time.
- **Holds — do not bump** the packages listed in `CLAUDE.md` § Gotchas.
- **Never put real family names anywhere** — tests, docs, code and comments use `Kid1/Kid2/Kid3`, `Parent1/Parent2`. Real values load at runtime from the gitignored `chota.config.ts`.
- **No secrets.** `.env*` and `chota.config.ts` are gitignored; never print or commit their contents.
