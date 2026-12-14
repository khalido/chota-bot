// A refresh that finds nothing must leave the last good save alone.
import { mkdir, mkdtemp, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

const reply = vi.hoisted(() => ({ json: undefined as unknown, week: null as unknown }));
vi.mock('#lib/server/log.ts', () => import('#lib/server/log.mock.ts'));
vi.mock('./sentral.ts', () => ({ withAnySentralCookie: async () => reply.json }));
vi.mock('./schoolterms.ts', () => ({ getSchoolWeek: async () => reply.week }));
const { refreshSentralNotices } = await import('./sentral-notices.ts');
const { refreshSentralCalendar } = await import('./sentral-calendar.ts');

const term = { term: 4, week: 9 };
const path = (name: string) => join(process.cwd(), 'data', 'sentral', name);

beforeEach(async () => {
	const dir = await mkdtemp(join(tmpdir(), 'sentral-empty-'));
	vi.spyOn(process, 'cwd').mockReturnValue(dir);
	await mkdir(join(dir, 'data', 'sentral'), { recursive: true });
	await writeFile(path('notices.json'), '{"asOf":"","notices":[]}');
	await writeFile(path('calendar.json'), 'last good');
});
afterEach(() => vi.restoreAllMocks());

it('notices: nothing, or only junk, fails in term time and keeps the save', async () => {
	reply.week = term;
	for (const json of [[], [{ id: 1, header: '???', publishDate: '08/12/2026' }]]) {
		reply.json = json;
		await expect(refreshSentralNotices()).rejects.toThrow(/kept the last save/);
	}
	expect(await readFile(path('notices.json'), 'utf8')).toBe('{"asOf":"","notices":[]}');
});

it('notices: nothing in the holidays is normal, and still keeps the save', async () => {
	reply.week = null;
	reply.json = [];
	expect(await refreshSentralNotices()).toBe(0);
	expect(await readFile(path('notices.json'), 'utf8')).toBe('{"asOf":"","notices":[]}');
});

it('calendar: an empty term fails and keeps the save', async () => {
	reply.week = term;
	reply.json = { events: {} };
	await expect(refreshSentralCalendar()).rejects.toThrow(/kept the last save/);
	expect(await readFile(path('calendar.json'), 'utf8')).toBe('last good');
});
