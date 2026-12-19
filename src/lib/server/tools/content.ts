/**
 * Saved content: links, photos, voice notes, documents and notes the family
 * asks chota to keep, each with a title, summary, full text and tags, so the
 * agent can find them again ("that article about sleep I saved").
 *
 * Saving: a link's page text comes from Exa, an X post's from the X API
 * (`tools/x.ts`) plus the page it links to; a PDF's text from unpdf (on the
 * box); a voice note's from its transcript. One small vision model then writes
 * the title, summary and, for a photo or a scanned PDF, the text it can see.
 * Jev tags the item from that (decisions/content-tags.json), and the verdict
 * goes in the `decision` table like every other judgment. Tags could come from
 * the describe call instead; Jev is used on purpose (KO, 28 Oct): its
 * per-tag probabilities are kept for tuning the threshold and tag list.
 *
 * Privacy is decided here, not by the model: saved in a direct message, an
 * item is private to its sender; saved in a group, it belongs to the family.
 * A search in a DM sees the asker's private items and the family's; a search
 * in a group sees only the family's. Ideas from yaad's `save_link`.
 */
import { readFile } from 'node:fs/promises';
import { randomUUID } from 'node:crypto';
import { and, desc, eq, or, sql, type SQL } from 'drizzle-orm';
import { generateText, Output } from 'ai';
import { readPage } from '#lib/server/exa.ts';
import { getPost, linkedPostId } from '#lib/server/tools/x.ts';
import { z } from 'zod';
import { db } from '#lib/server/db/index.ts';
import { content, decision } from '#lib/server/db/schema.ts';
import { decideBooleans, questionsHash, type Question } from '#lib/server/decide.ts';
import spec from '#lib/server/decisions/content-tags.json';
import { log, logErr } from '#lib/server/log.ts';

const SCOPE = 'content';
/** Reads photos and PDFs; the same small model as the group photo gate. */
const MODEL = 'google/gemini-3.5-flash-lite';
/** Text kept per item (~500K tokens: a whole book) and the part the model reads for the summary (~100K). */
const KEEP_CHARS = 2_000_000;
const MODEL_CHARS = 400_000;
/** A PDF with at least this much text is read on the box; less means a scan. */
const READ_ON_BOX = 300;

export type ContentRow = typeof content.$inferSelect;

/** A file that came with the message being answered (set by the router). */
const AttachmentSchema = z.object({
	kind: z.enum(['photo', 'voice', 'document']),
	path: z.string(),
	mimetype: z.string(),
	fileName: z.string().optional(),
	/** Already known: a voice note's transcript, a PDF's text. */
	text: z.string().optional()
});
export type Attachment = z.infer<typeof AttachmentSchema>;

/**
 * Who is asking and where — built by the channel router, never by the model.
 * The save/saved tools take it as their context; with none (the admin chat)
 * save refuses and search sees family items only.
 */
export const AskerSchema = z.object({
	/** Family member name; null when the channel couldn't tell. */
	sender: z.string().nullable(),
	isDM: z.boolean(),
	channel: z.string(),
	threadId: z.string(),
	messageId: z.string(),
	attachment: AttachmentSchema.optional(),
	/** An untagged group message handled quietly: lists only, never a save. */
	quiet: z.boolean().optional()
});
export type Asker = z.infer<typeof AskerSchema>;

/** The rows `asker` may see. In a group, never anyone's private items. */
export function visibleTo(asker: Pick<Asker, 'sender' | 'isDM'> | undefined): SQL {
	const family = eq(content.scope, 'family');
	if (!asker?.isDM || !asker.sender) return family;
	return or(family, and(eq(content.scope, 'private'), eq(content.sender, asker.sender)))!;
}

/** Where a new item goes: a DM makes it private to the sender. */
export const scopeFor = (asker: Pick<Asker, 'isDM'>) => (asker.isDM ? 'private' : 'family');

async function fetchPage(url: string): Promise<{ title: string; text: string }> {
	const page = await readPage(url, KEEP_CHARS);
	if (!page.text) throw new Error(`no readable text at ${url} (blocked, or a bot check)`);
	return { title: page.title ?? url, text: page.text };
}

/**
 * An X post from the X API (Exa returns nothing for x.com): the post, an
 * attached X Article's text, then the first page it links to, when Exa can
 * read it. A link that won't read leaves the post on its own.
 */
async function fetchXPost(url: string): Promise<{ title: string; text: string }> {
	const post = await getPost(url);
	const parts = [
		`@${post.author} on X${post.createdAt ? `, ${post.createdAt.slice(0, 10)}` : ''}:\n${post.text}`
	];
	if (post.article)
		parts.push([post.article.title, post.article.text].filter(Boolean).join('\n\n'));
	const link = post.links[0];
	if (link) {
		try {
			const page = await fetchPage(link);
			parts.push(`Linked page: ${page.title} (${link})\n\n${page.text}`);
		} catch (err) {
			logErr(SCOPE, `X post ${post.id}: its link ${link} didn't read; keeping the post alone`, err);
		}
	}
	return { title: post.article?.title ?? `@${post.author} on X`, text: parts.join('\n\n') };
}

const Described = z.object({
	title: z.string().describe('A short title, under 10 words.'),
	summary: z.string().describe('2–3 plain sentences: what it is and why someone kept it.'),
	text: z
		.string()
		.describe(
			'For a photo or scanned page: every readable word in it, then a line on what it shows. Otherwise empty.'
		)
});

/** Title, summary and (for images and scans) the visible text, from one model call. */
async function describe(
	what: string,
	note: string | undefined,
	body: { text: string } | { file: Buffer; mediaType: string }
) {
	const intro = `A ${what} a family member saved${note ? `, with the note "${note}"` : ''}.`;
	const { output } = await generateText({
		model: MODEL,
		output: Output.object({ schema: Described }),
		messages: [
			{
				role: 'user',
				content:
					'text' in body
						? [{ type: 'text', text: `${intro}\n\n${body.text.slice(0, MODEL_CHARS)}` }]
						: [
								{ type: 'text', text: intro },
								{ type: 'file', data: body.file, mediaType: body.mediaType }
							]
			}
		],
		abortSignal: AbortSignal.timeout(60_000)
	});
	return output;
}

const TAG_QUESTIONS: Record<string, Question & { type: 'boolean' }> = Object.fromEntries(
	Object.entries(spec.tags).map(([tag, meaning]) => [
		tag,
		{ type: 'boolean', instructions: `${spec.instructions} Tag "${tag}": ${meaning}` }
	])
);
const TAGS_HASH = questionsHash(TAG_QUESTIONS);

/** The tag names, for the search tool's description. */
export const TAG_NAMES = Object.keys(spec.tags);

/** Jev's tags for an item; none if Jev fails (it's a network call). */
async function tagsFor(item: { title: string; summary: string; text: string }, asker: Asker) {
	try {
		const state = { title: item.title, summary: item.summary, text: item.text.slice(0, 2000) };
		const { probabilities, model } = await decideBooleans(
			'content-tags',
			spec.model,
			state,
			TAG_QUESTIONS
		);
		const tags = Object.entries(probabilities)
			.filter(([, p]) => p >= spec.threshold)
			.sort((a, b) => b[1] - a[1])
			.map(([t]) => t);
		await db.insert(decision).values({
			id: randomUUID(),
			kind: 'content-tags',
			threadId: asker.threadId,
			messageId: asker.messageId,
			model,
			questionsHash: TAGS_HASH,
			probabilities: JSON.stringify(probabilities),
			pick: tags.join(',') || 'none',
			acted: tags.length > 0
		});
		return tags;
	} catch (err) {
		logErr(SCOPE, 'tagging failed; saving untagged', err);
		return [];
	}
}

export interface SaveInput {
	/** A web page to keep. */
	url?: string;
	/** Keep the file that came with this message. */
	attachment?: boolean;
	/** A note to keep on its own, or a note about the url/file. */
	note?: string;
	/** Tags the person named ("tag it aside"), kept alongside Jev's. */
	tags?: string[];
}

/** `Side Project!` → `side-project`; empty when nothing usable is left. */
export const normTag = (t: string) =>
	t
		.toLowerCase()
		.replace(/[^a-z0-9]+/g, '-')
		.replace(/^-|-$/g, '')
		.slice(0, 30);

/** Tags as stored: normalised, no repeats, in order. */
const joinTags = (tags: string[]) => [...new Set(tags.map(normTag).filter(Boolean))].join(',');

/** Save one item for `asker`. Returns the existing row if the same link was saved before. */
export async function saveContent(input: SaveInput, asker: Asker | undefined): Promise<ContentRow> {
	if (!asker?.sender) throw new Error("Can't tell who's asking, so I can't save it for them.");
	if (asker.quiet) throw new Error('Save only when someone asks to keep something.');
	const scope = scopeFor(asker);
	const base = {
		sender: asker.sender,
		scope,
		channel: asker.channel,
		threadId: asker.threadId,
		messageId: asker.messageId,
		note: input.note?.trim() || null,
		model: MODEL
	} as const;

	let item: Omit<typeof content.$inferInsert, keyof typeof base | 'tags'>;
	if (input.url) {
		// One X post arrives under many links (twitter.com, ?s=20, another author path): keep one.
		const xId = linkedPostId(input.url);
		const url = xId ? `https://x.com/i/status/${xId}` : input.url.trim();
		const [dupe] = await db
			.select()
			.from(content)
			.where(and(eq(content.url, url), eq(content.sender, asker.sender), eq(content.scope, scope)))
			.limit(1);
		// Sent again with tags ("save this, tag it aside"): add them to the one we have.
		if (dupe) return input.tags?.length ? retag(dupe, input.tags, []) : dupe;
		const onX = xId !== undefined;
		const page = onX ? await fetchXPost(url) : await fetchPage(url);
		const d = await describe(onX ? 'post on X' : 'web page', base.note ?? undefined, {
			text: page.text
		});
		item = { kind: 'link', url, title: d.title || page.title, summary: d.summary, text: page.text };
	} else if (input.attachment) {
		const a = asker.attachment;
		if (!a) throw new Error('There is no photo, voice note or document with this message.');
		const file = { file: a.path, fileName: a.fileName ?? null, mimetype: a.mimetype };
		if (a.kind === 'photo') {
			const d = await describe('photo', base.note ?? undefined, {
				file: await readFile(a.path),
				mediaType: a.mimetype
			});
			item = { kind: 'photo', ...file, title: d.title, summary: d.summary, text: d.text };
		} else if (a.kind === 'voice') {
			const said = a.text ?? '';
			const d = await describe('voice note transcript', base.note ?? undefined, { text: said });
			item = { kind: 'voice', ...file, title: d.title, summary: d.summary, text: said };
		} else {
			// A PDF with a text layer is read on the box; a scanned PDF or an image
			// goes to the model. Other types (Word, zip…) are kept but not read.
			const own = a.text ?? '';
			const name = a.fileName ?? 'file';
			const readable = a.mimetype === 'application/pdf' || a.mimetype.startsWith('image/');
			if (own.length < READ_ON_BOX && !readable) {
				item = {
					kind: 'document',
					...file,
					title: name,
					summary: `A ${a.mimetype} file, kept but not read (only PDFs and images are).`,
					text: [name, base.note].filter(Boolean).join(' ')
				};
			} else {
				const d = await describe(
					`document (${name})`,
					base.note ?? undefined,
					own.length >= READ_ON_BOX
						? { text: own }
						: { file: await readFile(a.path), mediaType: a.mimetype }
				);
				const text = own.length >= READ_ON_BOX ? own : d.text || own;
				item = { kind: 'document', ...file, title: d.title, summary: d.summary, text };
			}
		}
	} else if (input.note?.trim()) {
		const d = await describe('note', undefined, { text: input.note });
		item = { kind: 'note', title: d.title, summary: d.summary, text: input.note.trim() };
	} else {
		throw new Error('Nothing to save: give a link, a note, or send a file with the message.');
	}

	const text = (item.text ?? '').slice(0, KEEP_CHARS);
	const tags = await tagsFor({ title: item.title, summary: item.summary, text }, asker);
	const [row] = await db
		.insert(content)
		.values({ ...base, ...item, text, tags: joinTags([...(input.tags ?? []), ...tags]) })
		.returning();
	log(SCOPE, `saved ${row.kind} #${row.id} (${row.scope}) tags=${row.tags || '-'}`);
	return row;
}

async function retag(row: ContentRow, add: string[], remove: string[]): Promise<ContentRow> {
	const drop = new Set(remove.map(normTag));
	const tags = joinTags([...row.tags.split(','), ...add].filter((t) => !drop.has(normTag(t))));
	const [next] = await db.update(content).set({ tags }).where(eq(content.id, row.id)).returning();
	log(SCOPE, `retagged #${row.id} tags=${tags || '-'}`);
	return next;
}

/**
 * Add or remove tags on a saved item the asker can see, by the same rule as
 * search: their own private items, or family items.
 */
export async function retagContent(
	id: number,
	add: string[],
	remove: string[],
	asker: Asker | undefined
): Promise<ContentRow> {
	if (!asker?.sender) throw new Error("Can't tell who's asking.");
	if (asker.quiet) throw new Error('Change tags only when someone asks.');
	const [row] = await db
		.select()
		.from(content)
		.where(and(eq(content.id, id), visibleTo(asker)))
		.limit(1);
	if (!row) throw new Error(`No saved item #${id} that you can see.`);
	return retag(row, add, remove);
}

/** `%` and `_` in what someone typed are literal, not wildcards. */
const escapeLike = (s: string) => s.replace(/[\\%_]/g, (c) => `\\${c}`);

/** Items `asker` may see that match every word of `query`, newest first. */
export async function searchContent(
	query: string,
	asker: Pick<Asker, 'sender' | 'isDM'> | undefined,
	opts: { kind?: ContentRow['kind']; tag?: string; limit?: number } = {}
): Promise<ContentRow[]> {
	const words = query
		.toLowerCase()
		.split(/\s+/)
		.filter((w) => w.length > 1)
		.slice(0, 6);
	const matches = words.map((w) => {
		const p = `%${escapeLike(w)}%`;
		return or(
			...[
				content.title,
				content.summary,
				content.text,
				content.tags,
				content.note,
				content.url
			].map((col) => sql`${col} LIKE ${p} ESCAPE '\\'`)
		)!;
	});
	const filters = [visibleTo(asker), ...matches];
	if (opts.kind) filters.push(eq(content.kind, opts.kind));
	// A whole tag, not part of one ("read" must not match "to-read").
	if (opts.tag) {
		const p = `%,${escapeLike(normTag(opts.tag))},%`;
		filters.push(sql`(',' || ${content.tags} || ',') LIKE ${p} ESCAPE '\\'`);
	}
	return db
		.select()
		.from(content)
		.where(and(...filters))
		.orderBy(desc(content.createdAt))
		.limit(opts.limit ?? 8);
}
