/**
 * The content API that jaldi and khalido.org pull (docs/jaldi.md): one
 * person's private saved links, in the order they last changed, so a link
 * tagged days later comes round again. Links only for now: photos, voice
 * notes and documents wait for a file route and a look at what the token
 * should reach (a scanned letter's text is in `text`). Bearer token `CHOTA_TOKEN`; the person is
 * `chota.config.ts > contentApi.person`. Family saves and anyone else's
 * never appear.
 */
import { timingSafeEqual } from 'node:crypto';
import { and, asc, eq, gt, or, sql } from 'drizzle-orm';
import { CHOTA_TOKEN } from '$app/env/private';
import { db } from '#lib/server/db/index.ts';
import { content } from '#lib/server/db/schema.ts';
import { getConfig } from '#lib/server/config.ts';
import { normTag, type ContentRow } from '#lib/server/tools/content.ts';

export const MAX_LIMIT = 200;
const DEFAULT_LIMIT = 50;

/** Last change: a tag edit, else the save. */
const changed = sql<number>`coalesce(${content.updatedAt}, ${content.createdAt})`;

/** Why a request is turned away, or null when it may read. */
export function refuse(request: Request, token = CHOTA_TOKEN): Response | null {
	const person = getConfig().contentApi?.person;
	if (!token || !person) return Response.json({ error: 'not set up' }, { status: 503 });
	const given = Buffer.from(
		request.headers.get('authorization')?.match(/^Bearer\s+(.+)$/i)?.[1] ?? ''
	);
	const want = Buffer.from(token);
	if (given.length !== want.length || !timingSafeEqual(given, want))
		return Response.json({ error: 'unauthenticated' }, { status: 401 });
	return null;
}

const mine = () =>
	and(
		eq(content.sender, getConfig().contentApi!.person),
		eq(content.scope, 'private'),
		eq(content.kind, 'link')
	)!;

/** `<ms>.<id>`: the last item's change time and id. */
export const cursorOf = (r: ContentRow) => `${(r.updatedAt ?? r.createdAt).getTime()}.${r.id}`;

function parseCursor(c: string | null): { ms: number; id: number } | null {
	const m = c?.match(/^(\d+)\.(\d+)$/);
	return m ? { ms: Number(m[1]), id: Number(m[2]) } : null;
}

export interface ListOptions {
	cursor?: string | null;
	tag?: string | null;
	limit?: number;
	includeText?: boolean;
}

/** One page after `cursor`, oldest change first. Throws on a cursor it can't read. */
export async function listContent(opts: ListOptions) {
	const after = parseCursor(opts.cursor ?? null);
	if (opts.cursor && !after) throw new Error('bad cursor');
	const limit = Math.min(Math.max(1, Math.floor(opts.limit ?? DEFAULT_LIMIT)), MAX_LIMIT);
	const tag = opts.tag ? normTag(opts.tag) : '';
	const rows = await db
		.select()
		.from(content)
		.where(
			and(
				mine(),
				after
					? or(gt(changed, after.ms), and(eq(changed, after.ms), gt(content.id, after.id)))
					: undefined,
				tag ? sql`',' || ${content.tags} || ',' like ${`%,${tag},%`}` : undefined
			)
		)
		.orderBy(asc(changed), asc(content.id))
		.limit(limit + 1);
	const page = rows.slice(0, limit);
	return {
		items: page.map((r) => toItem(r, opts.includeText ?? false)),
		cursor: page.length ? cursorOf(page[page.length - 1]) : (opts.cursor ?? null),
		more: rows.length > limit
	};
}

/** One item with its text, or null when it isn't one of the person's private saves. */
export async function getContent(id: number) {
	const [row] = await db
		.select()
		.from(content)
		.where(and(mine(), eq(content.id, id)))
		.limit(1);
	return row ? toItem(row, true) : null;
}

const list = (s: string) => (s ? s.split(',') : []);

/** The API's shape: snake_case, ISO times, tags as arrays. */
export function toItem(r: ContentRow, withText: boolean) {
	return {
		id: r.id,
		kind: r.kind,
		url: r.url,
		title: r.title,
		summary: r.summary,
		note: r.note,
		tags: list(r.tags),
		suggested_tags: list(r.suggestedTags),
		author: r.author,
		site_name: r.siteName,
		published_at: r.publishedAt,
		source_kind: r.sourceKind,
		quote: r.quote,
		created_at: r.createdAt.toISOString(),
		updated_at: (r.updatedAt ?? r.createdAt).toISOString(),
		...(withText ? { text: r.text } : {})
	};
}
