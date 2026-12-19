/**
 * save + saved agent-tools — keep a link, photo, voice note, document or note,
 * and find it again later.
 *
 * Wraps `#lib/server/tools/content`. Who is asking, whether it's a DM, and the
 * file that came with the message arrive as tool context from the channel
 * router, never from the model — that is what keeps a DM save private to its
 * sender and keeps private items out of group answers. Called without context
 * (the admin chat), save refuses and search sees family items only.
 */
import { tool } from 'ai';
import { z } from 'zod';
import { sydneyYMD } from '#lib/time.ts';
import {
	AskerSchema,
	retagContent,
	saveContent,
	searchContent,
	TAG_NAMES
} from '#lib/server/tools/content.ts';

export const saveTool = tool({
	description:
		'Save something to find later: a web link, the photo / voice note / document sent with this message, or a short note. ' +
		'Use when the message is just a link, or someone says "save this", "keep this", "remember this link". ' +
		'Reads it and writes a title, summary and tags (takes ~10s). Saved in a direct message it is private to the sender; in a group it is shared with the family. Say which in your reply, with its number (#12). ' +
		'Tags they name ("tag it aside", "for the blog") go in tags. To change tags on something already saved, pass id (from an earlier save, the saved tool, or the #number in the message they replied to) with tags and/or untag, and nothing else.',
	inputSchema: z.object({
		url: z.string().url().describe('The link to save.').optional(),
		attachment: z
			.boolean()
			.describe('True to save the photo, voice note or document sent with this message.')
			.optional(),
		note: z
			.string()
			.describe('What they said about it ("for the school trip"), or the note itself.')
			.optional(),
		tags: z
			.array(z.string())
			.max(5)
			.describe('Tags they asked for, in their words: ["aside"].')
			.optional(),
		id: z.number().int().describe('An item already saved, to change its tags.').optional(),
		untag: z.array(z.string()).max(5).describe('Tags to remove, with id.').optional()
	}),
	contextSchema: z.object({ asker: AskerSchema.optional() }),
	execute: async ({ id, untag, ...input }, { context }) => {
		const row =
			id !== undefined
				? await retagContent(id, input.tags ?? [], untag ?? [], context.asker)
				: await saveContent(input, context.asker);
		return {
			saved: row.id,
			kind: row.kind,
			title: row.title,
			summary: row.summary,
			tags: row.tags ? row.tags.split(',') : [],
			private: row.scope === 'private'
		};
	}
});

export const savedTool = tool({
	description:
		'Search what the family saved with the save tool: links, photos, voice notes, documents, notes. ' +
		'Use for "that article I saved about…", "find the permission note PDF", "what recipes have we saved". ' +
		'In a direct message it includes the asker’s private items; in a group only family items.',
	inputSchema: z.object({
		query: z.string().describe('Words to look for: "sleep article", "excursion permission".'),
		kind: z.enum(['link', 'photo', 'voice', 'document', 'note']).optional(),
		tag: z
			.string()
			.describe(`Optional tag: ${TAG_NAMES.join(', ')}, or one they made up (aside).`)
			.optional()
	}),
	contextSchema: z.object({ asker: AskerSchema.optional() }),
	execute: async ({ query, kind, tag }, { context }) => {
		const rows = await searchContent(query, context.asker, { kind, tag });
		return {
			found: rows.map((r) => ({
				id: r.id,
				kind: r.kind,
				title: r.title,
				summary: r.summary.slice(0, 300),
				url: r.url,
				tags: r.tags,
				savedBy: r.sender,
				saved: sydneyYMD(r.createdAt),
				private: r.scope === 'private',
				hasFile: !!r.file
			}))
		};
	}
});
