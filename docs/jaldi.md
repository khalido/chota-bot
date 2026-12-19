# chota and jaldi

How chota (the family bot on the home Pi) and jaldi (KO's Mac launcher and agent, `~/code/jaldi`) work together. Agreed with the jaldi session on 30 Oct 2026; nothing is built. jaldi is still in heavy development, so this waits until both sides are ready.

## The shape

- **Both on Tailscale; jaldi always pulls.** jaldi's sidecar opens no port (its decisions, Sept 2026), so chota serves and jaldi polls. One bearer token (`CHOTA_TOKEN`) in chota's `.env` and in the Mac's environment; jaldi's synced config holds only the variable name.
- **Two content databases, on purpose.** chota keeps what the family forwards on WhatsApp and Telegram (`content` table, private per sender). jaldi's `content.db` keeps what KO chose to keep from X and feeds. KO's own chota saves also flow into jaldi's library; the other family members' private saves never leave the Pi.
- **jaldi doesn't copy chota's family tools,** and doesn't run its own Telegram bot (parked in jaldi's `ambient.md`, recommended left unbuilt): chota is the phone surface.

## What chota serves

1. **`GET /api/content`** (built 19 Dec 2026, `lib/server/content-api.ts`): one person's private saved links (`contentApi.person` in `chota.config.ts`), never family-group saves or anyone else's. Links only for now: photos, voice notes and documents carry transcripts and scanned text, so they wait for the file route and a decision on what this token may read. Bearer `CHOTA_TOKEN`, checked in the hook guard and in each handler; answers 503 until both are set.
   - Order: last change first to last (`updated_at`, then `id`). A save tagged later comes round again, so a late `#aside` is picked up.
   - Query: `cursor` (from the last response; leave it out to start), `tag`, `limit` (default 50, max 200), `include_text=1`.
   - Response: `{ items, cursor, more }`. Pass `cursor` back next time; with no new items it comes back unchanged.
   - Each item: `id`, `kind`, `url`, `title`, `summary`, `note`, `tags`, `suggested_tags` (arrays), `author`, `site_name`, `published_at` (YYYY-MM-DD), `source_kind` (article, tweet, youtube, repo, paper, podcast, book, other), `quote`, `created_at`, `updated_at`; `text` only with `include_text=1`.
   - **`GET /api/content/<id>`**: one item with its `text`; 404 if it isn't one of the person's private saves.
   - Metadata comes from the save's own Flash-Lite call, for links only: Exa's (or X's) byline and date first, then the model's. A quote not found word for word in the text is dropped. If the metadata call fails, the link saves with a plain summary and no metadata. `suggested_tags` come only from `contentApi.tags` (the blog's list). Saves from before 19 Dec have them empty.
   - Not built: `GET /api/content/<id>/file` for a PDF or photo.

2. **An MCP endpoint (`/mcp`)** with a fixed set of chota's tools. Calls act as KO in a DM, so his private saves show. Tool names stay stable: jaldi shows them as `chota_<tool>`. jaldi approves reads (calendar, bus, saved, lists) without asking and asks KO every time for anything that leaves the house (print, post to the family, remind the kids). jaldi side: `url` servers in `mcp/servers.ts` and `connect.ts` (`@ai-sdk/mcp` already takes `transport: { type: 'http', url, headers }`).
3. **`GET /api/pings?since=<id>`**: chota's alerts and nudges as `{id, at, kind, title, body?, url?, urgency}`, ids stable so a dismissed ping stays dismissed. jaldi shows them as a HUD rail line and decides itself whether to interrupt (chota's urgency is one input). Needs a small table that every alert writes to; build it with the first proactive job.

"Print this", "send to family" and "remind the kids" from the Mac are jaldi's agent calling the MCP tools; a launcher row only if jaldi's usage log later shows KO reaching for them.

## Needs from KO before building

- Which family member in `chota.config.ts` is KO, and which admin email belongs to whom (for the token's identity and the `/saved` page).
