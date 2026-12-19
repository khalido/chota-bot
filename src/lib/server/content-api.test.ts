import { beforeAll, describe, expect, it, vi } from 'vitest';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { getTableColumns } from 'drizzle-orm';
import * as schema from '#lib/server/db/schema.ts';
import { CONTENT_TABLE } from '#lib/server/tools/content.fixture.ts';

const sqlite = new Database(':memory:');
sqlite.exec(CONTENT_TABLE);
const db = drizzle(sqlite, { schema });
vi.mock('#lib/server/db/index.ts', () => ({ db }));
vi.mock('#lib/server/log.ts', () => import('#lib/server/log.mock.ts'));
vi.mock('$app/env/private', () => ({ CHOTA_TOKEN: 'secret-token' }));
vi.mock('#lib/server/config.ts', () => ({
	getConfig: () => ({ contentApi: { person: 'Parent1' } })
}));

const { listContent, getContent, refuse } = await import('./content-api');

const row = (sender: string, scope: 'private' | 'family', title: string, at: number) => ({
	sender,
	scope,
	kind: 'link' as const,
	channel: 'whatsapp',
	threadId: 't',
	messageId: 'm',
	title,
	summary: 's',
	text: 'full text',
	tags: '',
	createdAt: new Date(at),
	updatedAt: new Date(at)
});

let first: number;
beforeAll(async () => {
	const rows = await db
		.insert(schema.content)
		.values([
			row('Parent1', 'private', 'one', 1000),
			row('Parent1', 'private', 'two', 2000),
			row('Parent1', 'family', 'group save', 3000),
			row('Parent2', 'private', 'not theirs', 4000),
			row('Parent1', 'private', 'three', 5000),
			{ ...row('Parent1', 'private', 'a voice note', 6000), kind: 'voice' as const }
		])
		.returning();
	first = rows[0].id;
});

const req = (auth?: string) =>
	new Request('http://chota/api/content', auth ? { headers: { authorization: auth } } : {});

describe('content API', () => {
	it('needs the bearer token', () => {
		expect(refuse(req())?.status).toBe(401);
		expect(refuse(req('Bearer wrong'))?.status).toBe(401);
		expect(refuse(req('Bearer secret-token'))).toBeNull();
		expect(refuse(req('bearer secret-token'))).toBeNull();
		expect(refuse(req('secret-token'))?.status).toBe(401);
		expect(refuse(req('Bearer x'), '')?.status).toBe(503);
	});

	it("serves only the person's private links, in pages, without text unless asked", async () => {
		const a = await listContent({ limit: 2 });
		expect(a.items.map((i) => i.title)).toEqual(['one', 'two']);
		expect(a.more).toBe(true);
		expect(a.items[0]).not.toHaveProperty('text');
		const b = await listContent({ cursor: a.cursor, includeText: true });
		expect(b.items.map((i) => i.title)).toEqual(['three']);
		expect(b.items[0].text).toBe('full text');
		expect(b.more).toBe(false);
		// Nothing new: the cursor stays put.
		expect((await listContent({ cursor: b.cursor })).cursor).toBe(b.cursor);
	});

	it('brings an item round again when it is tagged later, and filters by tag', async () => {
		const { cursor } = await listContent({});
		db.$client
			.prepare('update content set tags = ?, updated_at = ? where id = ?')
			.run('aside', 9000, first);
		const later = await listContent({ cursor });
		expect(later.items.map((i) => [i.title, i.tags])).toEqual([['one', ['aside']]]);
		expect((await listContent({ tag: 'Aside' })).items.map((i) => i.title)).toEqual(['one']);
	});

	it('gets one item in full, and nobody else’s', async () => {
		expect((await getContent(first))?.text).toBe('full text');
		const theirs = sqlite.prepare("select id from content where title = 'not theirs'").get() as {
			id: number;
		};
		expect(await getContent(theirs.id)).toBeNull();
		await expect(listContent({ cursor: 'junk' })).rejects.toThrow(/bad cursor/);
	});
});

it('the test table has every column the schema has', () => {
	const cols = (sqlite.prepare('pragma table_info(content)').all() as { name: string }[]).map(
		(c) => c.name
	);
	expect(cols.sort()).toEqual(
		Object.values(getTableColumns(schema.content))
			.map((c) => c.name)
			.sort()
	);
});
