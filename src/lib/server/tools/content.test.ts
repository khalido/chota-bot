import { beforeAll, describe, expect, it, vi } from 'vitest';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as schema from '#lib/server/db/schema.ts';

const sqlite = new Database(':memory:');
sqlite.exec(`CREATE TABLE content (
	id integer PRIMARY KEY AUTOINCREMENT NOT NULL, sender text NOT NULL, scope text NOT NULL,
	kind text NOT NULL, channel text NOT NULL, thread_id text NOT NULL, message_id text NOT NULL,
	url text, file text, file_name text, mimetype text, title text NOT NULL, summary text NOT NULL,
	text text NOT NULL, tags text NOT NULL, note text, model text, created_at integer NOT NULL)`);
const db = drizzle(sqlite, { schema });
vi.mock('#lib/server/db/index.ts', () => ({ db }));
vi.mock('#lib/server/log.ts', () => import('#lib/server/log.mock.ts'));
const readPage = vi.fn();
vi.mock('#lib/server/exa.ts', () => ({ readPage }));

const { saveContent, searchContent, scopeFor, retagContent, normTag } = await import('./content');
const { savedTool } = await import('#lib/server/agent/tools/content.ts');

const row = (sender: string, scope: 'private' | 'family', title: string) => ({
	sender,
	scope,
	kind: 'link' as const,
	channel: 'telegram',
	threadId: 't',
	messageId: 'm',
	title,
	summary: 'about sleep',
	text: 'sleep research',
	tags: 'health'
});

beforeAll(async () => {
	await db
		.insert(schema.content)
		.values([
			row('Parent1', 'private', 'Parent1 private sleep article'),
			row('Parent2', 'private', 'Parent2 private sleep article'),
			row('Kid1', 'family', 'Family sleep article')
		]);
});

const titles = async (asker: { sender: string | null; isDM: boolean }) =>
	(await searchContent('sleep', asker)).map((r) => r.title).sort();

describe('content privacy', () => {
	it('saves in a DM as private, in a group as family', () => {
		expect(scopeFor({ isDM: true })).toBe('private');
		expect(scopeFor({ isDM: false })).toBe('family');
	});

	it('a DM search sees the asker’s private items and the family’s, not others’ private ones', async () => {
		expect(await titles({ sender: 'Parent1', isDM: true })).toEqual([
			'Family sleep article',
			'Parent1 private sleep article'
		]);
	});

	it('a group search never shows private items, even the asker’s own', async () => {
		expect(await titles({ sender: 'Parent1', isDM: false })).toEqual(['Family sleep article']);
	});

	it('an unknown asker sees family items only', async () => {
		expect(await titles({ sender: null, isDM: true })).toEqual(['Family sleep article']);
	});

	it('needs every word to match', async () => {
		expect(await searchContent('sleep nonsenseword', { sender: 'Parent1', isDM: true })).toEqual(
			[]
		);
	});
});

describe('content search matching', () => {
	beforeAll(async () => {
		await db.insert(schema.content).values([
			{ ...row('Kid1', 'family', 'Book list'), tags: 'to-read', text: 'novels' },
			{ ...row('Kid1', 'family', 'Score 100% sure'), tags: 'school', text: 'quiz' }
		]);
	});

	it('matches a whole tag, not part of one', async () => {
		const asker = { sender: 'Kid1', isDM: false };
		expect(await searchContent('', asker, { tag: 'read' })).toEqual([]);
		expect((await searchContent('', asker, { tag: 'to-read' })).map((r) => r.title)).toEqual([
			'Book list'
		]);
	});

	it('treats % and _ as plain characters', async () => {
		const asker = { sender: 'Kid1', isDM: false };
		expect((await searchContent('100%', asker)).map((r) => r.title)).toEqual(['Score 100% sure']);
		expect(await searchContent('Sc_re', asker)).toEqual([]);
	});
});

describe('privacy through the tools', () => {
	const call = { toolCallId: 'c', messages: [] };
	const found = async (asker?: { sender: string | null; isDM: boolean }) => {
		const ctx = asker && { ...asker, channel: 'test', threadId: 't', messageId: 'm' };
		const out = (await savedTool.execute!(
			{ query: 'sleep' },
			{ ...call, context: { asker: ctx } }
		)) as { found: { title: string; private: boolean }[] };
		return out.found;
	};

	it('a group search through the tool never returns private items', async () => {
		expect((await found({ sender: 'Parent1', isDM: false })).some((r) => r.private)).toBe(false);
	});

	it('no asker (the admin chat) sees family items only', async () => {
		expect((await found()).some((r) => r.private)).toBe(false);
	});

	it('a DM search through the tool does see the asker’s own', async () => {
		expect((await found({ sender: 'Parent1', isDM: true })).some((r) => r.private)).toBe(true);
	});

	it('save refuses without a known sender, and on a quiet turn', async () => {
		const asker = { sender: null, isDM: true, channel: 't', threadId: 't', messageId: 'm' };
		await expect(saveContent({ note: 'x' }, asker)).rejects.toThrow(/who's asking/);
		await expect(saveContent({ note: 'x' }, undefined)).rejects.toThrow(/who's asking/);
		await expect(
			saveContent({ note: 'x' }, { ...asker, sender: 'Parent1', quiet: true })
		).rejects.toThrow(/only when someone asks/);
	});
});

describe('saving X links', () => {
	it('one X post under another link is the same save, with no fetch', async () => {
		await db
			.insert(schema.content)
			.values({ ...row('Parent1', 'private', 'Saved X post'), url: 'https://x.com/i/status/42' });
		const asker = { sender: 'Parent1', isDM: true, channel: 't', threadId: 't', messageId: 'm' };
		const saved = await saveContent({ url: 'https://twitter.com/someone/status/42?s=20' }, asker);
		expect(saved.title).toBe('Saved X post');
	});
});

describe('saving web links', () => {
	it('refuses a page Exa has no text for (blocked, or a bot check), and saves nothing', async () => {
		readPage.mockResolvedValueOnce({ title: 'Just a moment...', text: '' });
		const asker = { sender: 'Parent1', isDM: true, channel: 't', threadId: 't', messageId: 'm' };
		await expect(saveContent({ url: 'https://walled.example.com/a' }, asker)).rejects.toThrow(
			/no readable text/
		);
		expect(
			sqlite.prepare("select count(*) n from content where url like '%walled%'").get()
		).toEqual({ n: 0 });
	});
});

describe('tags they name', () => {
	const asker = { sender: 'Parent1', isDM: true, channel: 't', threadId: 't', messageId: 'm' };

	it('adds them to a link saved before, normalised and without repeats', async () => {
		await db.insert(schema.content).values({
			...row('Parent1', 'private', 'Blog-worthy post'),
			url: 'https://example.com/a',
			tags: 'to-read'
		});
		const saved = await saveContent(
			{ url: 'https://example.com/a', tags: ['Aside', 'to read'] },
			asker
		);
		expect(saved.tags).toBe('to-read,aside');
		expect(normTag('Side Project!')).toBe('side-project');
	});

	it('adds and removes tags later by number, only on items the asker can see', async () => {
		const [mine] = await db
			.insert(schema.content)
			.values(row('Parent1', 'private', 'Mine'))
			.returning();
		const [theirs] = await db
			.insert(schema.content)
			.values(row('Parent2', 'private', 'Theirs'))
			.returning();
		expect((await retagContent(mine.id, ['aside'], ['health'], asker)).tags).toBe('aside');
		await expect(retagContent(theirs.id, ['aside'], [], asker)).rejects.toThrow(/No saved item/);
		await expect(retagContent(mine.id, ['x'], [], { ...asker, quiet: true })).rejects.toThrow();
		expect((await searchContent('mine', asker, { tag: 'aside' })).map((r) => r.title)).toEqual([
			'Mine'
		]);
	});
});
