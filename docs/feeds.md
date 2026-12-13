# Feed reader

**Live on the box since 10 Dec, digests included.** Code in `src/lib/server/feeds/`. chota pulls a list of RSS and Atom feeds, keeps a year of entries with their text (KO, 9 Dec: it's an archive worth searching, a blog's posts are small), and a decision model tags each entry and scores whether it's worth showing. The agent answers "what's new in X" from it; later, KO's morning brief and the kids' science paper print from it. Our own code on `feedsmith`, the way jaldi does it, not a reader server: Miniflux needs Postgres and a UI we wouldn't use.

## Sources

A `feeds` list in `chota.config.ts`: `{ url, topic, for?: 'ko' | 'kids' | 'family', noRewrite?: true }`. Topic and audience live on the feed, so changing a feed is an edit and a deploy. KO's own blogs come from jaldi's `feeds.opml` (cars left out), copied into the list by hand for now.

| Topic    | Feeds                                                                                                                                                                                                                                            | Notes                                                                      |
| -------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------- |
| ai       | Simon Willison `simonwillison.net/atom/everything/`, Anthropic News and Engineering (Olshansk/rss-feeds mirror), Sebastian Raschka, seangoedecke, Armin Ronacher, karpathy, Eugene Yan, Vicki Boykis, Import AI, Latent Space, Hugging Face blog | HF blog sends ~930 items: newest 50 only. Ronacher sends empty summaries.  |
| tech     | Hacker News, stories over 80 comments and 100 points, from its own search API (`hn.algolia.com`; `hnrss.org`'s filtered feeds stopped answering on 10 Dec)                                                                                       | hnrss times out now and then; the description carries the discussion link. |
| pakistan | Dawn `dawn.com/feeds/pakistan/`, Express Tribune `tribune.com.pk/feed/home`, Geo `geo.tv/rss/1/1`, NYT Pakistan                                                                                                                                  | Dawn is ~230 a week: the score does the cutting.                           |
| science  | Quanta `quantamagazine.org/feed/`, NASA `nasa.gov/feed/`, Smithsonian science, BBC science, ScienceDaily                                                                                                                                         |                                                                            |
| kids     | Science News Explores `snexplores.org/feed`, The Conversation Curious Kids (atom; redirects)                                                                                                                                                     | Curious Kids is CC BY-ND: `noRewrite`, print it as sent with credit.       |
| other    | xkcd, Carbon Commentary                                                                                                                                                                                                                          | Optional.                                                                  |

Quiet for 30 days, left out until they post: Julia Evans, Lil'Log, Peter Steinberger, rachelbythebay, Zhengdong Wang. No working feed: DOGOnews, Frontiers for Young Minds, The Batch.

**Wikipedia** isn't a feed: `tools/wikipedia.ts` fetches the day's featured content (`api.wikimedia.org/feed/v1/wikipedia/en/featured/YYYY/MM/DD`: article of the day, On this day) once a day into a cache, like `apod.ts`. CC BY-SA, credit "Wikipedia". It's the sourced-facts pool for the kids' sheets.

## Tables

`src/lib/server/feeds/schema.ts`, timestamps as `timestamp_ms` like the other tables. Its own file, `data/feeds.db` (`feeds/db.ts`), so a year of text stays out of `home.db` and its nightly backup. Migrations live in `drizzle-feeds/` and run when the app opens the file, not in `deploy.sh`: change the schema, then `bunx drizzle-kit generate --config drizzle-feeds.config.ts --name <what>`.

- `feed`: url (unique), title, topic, audience, no_rewrite, final_url (after redirects), etag, last_modified, fetched_at, last_ok_at, last_error, consecutive_failures, next_fetch_at, gone (a 410: never fetched again and listed in the stale alert; take it out of the config, or clear `gone` by hand if the site comes back).
- `feed_entry`: feed_id, guid (unique per feed), canonical_url (link with `utm_*` stripped, indexed), title, link, author, published_at (null when unparseable), seen_at, summary (~500 chars), body_truncated, image_url, discussion_url (HN), tags, pick_p, pick_model, pick_hash, judged_at, judge_attempts, expired_at, digest, digest_by, digest_tries, then the big columns last: judgement (every probability) and body (the feed's own text, capped ~256 KB). SQLite reads past a large value to reach a column after it, so the filters never touch a year of text. A column added later means rebuilding the table, not `ALTER TABLE … ADD` (which puts it last): see `drizzle-feeds/0001_digest.sql`.
- Indexes: (judged_at, seen_at) for the judge queue; (feed_id, published_at) and canonical_url for the `news` tool.

## Fetch: `feeds/parse.ts` + `feeds/sync.ts`, job `feed-refresh`, hourly

- Copy jaldi's approach (`~/code/jaldi/jaldi-agent/src/feeds/feeds.ts`): `feedsmith`'s `parseFeed`; conditional GET with the stored ETag and Last-Modified, a 304 only bumps `fetched_at`; guid, else id, else link, else drop; relative links resolved against the feed URL; dates fall back to `dc:date` and Atom `updated`.
- 4 feeds at a time, 30 s each (all redirect hops and the body read included), a real User-Agent, at most 5 redirects, the response capped at 5 MB, only the newest 50 items within the year read (an undated item counts as new). A future date becomes `seen_at`. Bodies are decoded as UTF-8: check a new non-English feed's text before trusting it.
- HTML to text with `cheerio` (already installed): drop `script` and `style`, keep breaks between blocks. A long description with no content is the full text (Simon's feed) and becomes the body.
- Per-feed backoff: the first two failures retry next hour, then 2, 4, 8… hours, at most a day; `Retry-After` is honoured; a 410 parks the feed.
- One failing feed records `last_error` and the run goes on. The job fails only when every feed is failing or backing off after failures (`alertAfter: 2`). Feeds failing for 48 h, or never fetched after 5 tries, go in one rolled-up alert (`feeds:stale`, cleared when they recover).
- Entries keep their text for 365 days (`KEEP_DAYS`, one constant). Past that they lose summary and body and get `expired_at`; the row stays, so the feed listing them again doesn't bring them back as new. A shorter keep for busy feeds (Dawn, HN) comes later, once we see the sizes.
- No page fetching here. A print or brief that uses an entry with only a teaser fetches that one page when it needs it.

## Judge: `feeds/judge.ts` + `decisions/feed-pick.json`, job `feed-judge`, at :10 past

- Unjudged entries, newest published first, at most 150 a run (about 40 s; a 6-minute budget stops it well under the job cap). One `decideBooleans` call per entry asks "worth showing?" and the tag questions together (tags: ai, science, maths, space, education, kid-friendly, … in `decisions/feed-pick.json` with the threshold; tune there, not in code). Measured 9 Dec: ~240 ms an entry.
- Never runs alongside a fetch: both jobs run through one process-wide lock (`withFeeds()`, the promise chain `browser-lock.ts` uses, lifted into a shared `makeLock()` both import). A judge run that starts while `feed-refresh` is still going waits for it to finish, so it judges the whole batch and sees settled rows; a fetch waits for a judge run the same way. The `news` tool only reads and takes no lock.
- Stores every probability, the model id and the questions' hash on the row; `pick_p` is never thresholded here, readers pick their own cut.
- A Jev error counts against an entry only when others in the same run were judged; three failures in a row with no success means Jev is down, and the run stops without charging anyone. After 3 charged attempts an entry is left unjudged. `recordIdle: false`, `alertAfter: 3`.

## Digest: `feeds/digest.ts` + `feeds/web.ts`, job `feed-digest`, at :20 past

A short write-up of the newest entries, made by the first recipe that takes an entry. The recipes and their prompts live in `jobs/feed-digest.ts`, so tuning one is an edit there (KO, 10 Dec).

| Recipe | Takes                                                                                                                                             | Reads                                                                                          | Model                          |
| ------ | ------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------- | ------------------------------ |
| hn     | every Hacker News entry; skips a thread under 80 comments, or whose article can't be read (the model guessed facts from the comments; KO, 13 Dec) | the article (Exa) and the top comments with up to 3 direct replies each, 40 in all (HN's APIs) | `deepseek/deepseek-v4.1-flash` |
| kids   | science and kids topics, tagged kid-friendly, worth ≥ 0.7, not noRewrite                                                                          | the feed's text, or the page when the feed sends a teaser                                      | `anthropic/claude-haiku-5.5`   |
| brief  | the parents' AI and tech feeds, worth ≥ 0.6                                                                                                       | the same                                                                                       | `anthropic/claude-haiku-5.5`   |

- Three columns on `feed_entry`, one digest per entry (KO, 10 Dec): `digest`, `digest_by` (`<recipe> · <model>`, or `<recipe> · skip: <why>` when a page had nothing to read: never retried) and `digest_tries` (3 and it stops). A fetched article longer than the stored body replaces it.
- Only judged entries from the last 3 days, newest first, 20 a run. The same story from two feeds gets one digest per recipe (by canonical URL), so a blog post that later makes HN best still gets the thread's view.
- Failures are charged only when the same recipe worked for others in the run, so a model, HN or Exa outage can't use up the newest entries. A recipe that fails three times with nothing made is left for the next run while the others go on, and a skip doesn't count as working (it never reached the model). A run counts as failed, for the alert, when a recipe was down. A page that's down for now (Exa reports a 5xx or 429) is a failure and is retried; a blocked or missing one is skipped for good. A no-rewrite feed (CC BY-ND) is never summarised, by any recipe.
- Haiku's thinking is off: it ate the output budget and cut digests short. A digest cut off at the token limit fails rather than being stored.
- Trial on 10 Dec against the box's entries: 20 digests in 51 s, none failed. For HN, DeepSeek kept to two sentences (~55 words) and caught the thread's corrections; Haiku ran to 110 words, Gemini Flash Lite was vaguer, GPT-5 mini read like shorthand. About $0.002–0.003 a thread.
- Fetching is chota's own TypeScript, not kotools (KO, 10 Dec: what runs often lives in chota; `ko` is for occasional asks). A thread is Algolia's tree in the order of Firebase's `kids` (HN's own ranking); deleted comments are left out. An article is Exa's text of the page: empty means the page can't be read, so the entry is skipped. Rerun with these fetchers on 10 Dec: 20 digests in 30 s, none failed.

## Use

- **Agent tool `news`** (`agent/tools/news.ts` over `feeds/read.ts > findNews`): topic, tag, words, days (up to 365) → entries best first (unjudged count as 0.5), then newest, with links and the digest when there is one. The same story from two feeds is one item, keeping the HN discussion link and the no-rewrite rule. "What's new in AI", "any Pakistan news today", "what has Karpathy written this year". Words are looked for in the digest too. Search is plain `LIKE`; add FTS5 if it gets slow on the Pi.
- **"Tell me more about the second one"** (13 Dec): `news` with `open` set to a link, an HN thread or title words returns the stored text (`feeds/read.ts > openEntry`, up to 16,000 characters), the longest copy when two feeds have it. Not by id: chat history keeps the agent's words, not its tool results (`agent/history.ts`), so the link in its earlier reply is what survives. Tried on the box's data with the live model: three lists, three follow-ups, each opened the right entry with no web fetch.
- Later: a kid's on-demand prints. They read this table; nothing new to fetch.

## Next (KO picked these, 13 Dec; not built)

In this order: the first builds the A4 printing that the second reuses.

1. **Weekly kids' science sheet, A4.** Black and white, both sides, on the Brother laser (`docs/printers.md` §A4; layout rules in the `print-brief` skill: no grey, so line drawings and no photos). 4–5 kids' digests not printed before, spread across tags and feeds, a curios puzzle with last week's answer, and one Curious Kids piece with credit, whole or not at all (CC BY-ND; about one arrives a week). Proposed time: Saturday 08:00. The printer is usually on; when it isn't, CUPS holds the job until it is, and the job should say so.
2. **KO's morning brief, A4.** The `print-brief` template's "From your feeds" block filled with 4–6 HN and brief digests not shown before, at most two from one feed, and the same links on Telegram since paper has none.

They share two new things: one function from HTML to a printed A4 sheet (Chromium to PDF, the fit check, `lp`), and a small table of what was printed (entry, edition, when). Not a column on `feed_entry`, which would need another rebuild. Supply is no problem: the week to 13 Dec gave 123 kids' digests and about 60 for KO.

## Tests

`feeds/*.test.ts`: fixture RSS and Atom feeds and a stubbed `fetch` (dedupe, a 304, a redirect, a huge feed, a future date, backoff, expiry not re-inserting, stale feeds), the judge with `decide` mocked (ordering, outage, budget), and the `news` query. A scratch run on 9 Dec against the real list: 23 of 24 feeds, 565 entries in 2.6 s (hnrss gave a 502).

## Open

- A retention cycle: per-feed keep days or shrinking old entries to title and summary, decided once a few months of sizes are in. `/admin` should show rows and MB per feed (`feedStatus` in `feeds/read.ts` has the counts).
- `tools/wikipedia.ts`, not built yet.
- Whether chota should read jaldi's `feeds.opml` directly (it lives in KO's Google Drive, not on the Pi) instead of a copied list.
- Where a keep/bookmark step goes: jaldi found KO read 9 of 1,320 entries, so picking matters more than read state.
