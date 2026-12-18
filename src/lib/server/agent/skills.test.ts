import { beforeEach, describe, expect, it, vi } from 'vitest';
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import * as schema from '#lib/server/db/schema.ts';

const sqlite = new Database(':memory:');
sqlite.exec(`CREATE TABLE chat_skill (session_id text PRIMARY KEY NOT NULL, skill text NOT NULL,
	state text DEFAULT '' NOT NULL, started_at integer NOT NULL, updated_at integer NOT NULL);`);
const db = drizzle(sqlite, { schema });
vi.mock('#lib/server/db/index.ts', () => ({ db }));

const { SKILLS, parseSkill, activeSkill, startSkill, saveSkillState, stopSkill, skillsBlock } =
	await import('./skills');
const { skillTool } = await import('./tools/skill');

const run = async (input: Record<string, unknown>, sessionId?: string) =>
	(await skillTool.execute!(
		input as never,
		{
			toolCallId: 't',
			messages: [],
			context: { sessionId }
		} as never
	)) as unknown as Record<string, unknown>;

beforeEach(() => sqlite.exec('DELETE FROM chat_skill'));

describe('skill files', () => {
	it('loads the tutor, with its header read and the credit comment left out of the prompt', () => {
		const tutor = SKILLS.find((s) => s.name === 'socratic-tutor');
		expect(tutor?.description).toMatch(/teach me/);
		expect(tutor?.body).toMatch(/^# Tutor/);
		expect(tutor?.body).not.toMatch(/janestreet|<!--/);
	});

	it('refuses a file without a proper header', () => {
		expect(() => parseSkill('x/SKILL.md', '# no header')).toThrow(/header/);
		expect(() => parseSkill('x/SKILL.md', '---\nname: x\n---\nbody')).toThrow(/description/);
	});
});

describe('a skill in one chat', () => {
	it('starts, saves notes, shows in that chat only, and stops', () => {
		startSkill('s1', 'socratic-tutor');
		expect(saveSkillState('s1', 'French verbs: present 2/3')).toBe(true);
		expect(activeSkill('s1')?.state).toBe('French verbs: present 2/3');
		expect(skillsBlock('s1')).toMatch(
			/socratic-tutor skill is on[\s\S]*French verbs: present 2\/3/
		);
		expect(skillsBlock('s2')).not.toMatch(/is on/);
		expect(skillsBlock(undefined)).toMatch(/- socratic-tutor:/);
		expect(stopSkill('s1')).toBe(true);
		expect(activeSkill('s1')).toBeNull();
	});

	it('starts fresh, dropping old notes', () => {
		startSkill('s1', 'socratic-tutor');
		saveSkillState('s1', 'old topic');
		startSkill('s1', 'socratic-tutor');
		expect(activeSkill('s1')?.state).toBe('');
	});
});

describe('the skill tool', () => {
	it('needs a chat, a known skill, and a started skill before saving', async () => {
		expect(await run({ action: 'start', name: 'socratic-tutor' })).toHaveProperty('error');
		expect(await run({ action: 'start', name: 'nope' }, 's1')).toMatchObject({
			error: expect.stringContaining('socratic-tutor')
		});
		expect(await run({ action: 'save', state: 'x' }, 's1')).toHaveProperty('error');
	});

	it('returns the instructions on start, then saves and stops', async () => {
		const started = await run({ action: 'start', name: 'socratic-tutor' }, 's1');
		expect(started).toMatchObject({
			started: 'socratic-tutor',
			instructions: expect.stringMatching(/^# Tutor/)
		});
		expect(await run({ action: 'save', state: 'map' }, 's1')).toEqual({ saved: true });
		expect(await run({ action: 'stop' }, 's1')).toEqual({ stopped: true });
		expect(await run({ action: 'stop' }, 's1')).toHaveProperty('error');
	});
});

describe('guards', () => {
	it('switches off a skill left alone for over two weeks', () => {
		startSkill('s1', 'socratic-tutor', new Date('2026-12-01T00:00:00Z'));
		expect(activeSkill('s1', new Date('2026-12-10T00:00:00Z'))).not.toBeNull();
		expect(activeSkill('s1', new Date('2026-12-16T00:00:00Z'))).toBeNull();
		expect(activeSkill('s1', new Date('2026-12-01T00:00:00Z'))).toBeNull();
	});

	it('won’t start in a group chat', async () => {
		const r = await skillTool.execute!(
			{ action: 'start', name: 'socratic-tutor' } as never,
			{
				toolCallId: 't',
				messages: [],
				context: { sessionId: 'g1', isDM: false }
			} as never
		);
		expect(r).toHaveProperty('error');
		expect(activeSkill('g1')).toBeNull();
	});
});
