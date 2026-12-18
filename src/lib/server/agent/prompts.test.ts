import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/server/log.ts', () => import('#lib/server/log.mock.ts'));
const { kidHint, personaHint, GROUP_HINT } = await import('./prompts');

describe('kidHint', () => {
	it('gives the age from the birth year, and works without one', () => {
		const now = new Date('2026-12-18T10:00:00+11:00');
		expect(kidHint('Kid1', 2014, now)).toMatch(/^\[Kid1, about 12 is a kid\./);
		expect(kidHint('Kid2', undefined, now)).toMatch(/^\[Kid2 is a kid\./);
		expect(kidHint('Kid1', 2014, now)).toMatch(/family-friendly/);
	});
});

describe('personaHint', () => {
	const now = new Date('2026-12-18T10:00:00+11:00');
	const kid = { name: 'Kid1', role: 'kid' as const, born: 2014 };
	const parent = { name: 'Parent1', role: 'parent' as const };

	it('adds the kid note for a kid in a DM or a group, and nothing for a parent DM', () => {
		expect(personaHint(kid, true, now)).toBe(kidHint('Kid1', 2014, now));
		expect(personaHint(kid, false, now)).toBe(`${GROUP_HINT}\n${kidHint('Kid1', 2014, now)}`);
		expect(personaHint(parent, false, now)).toBe(GROUP_HINT);
		expect(personaHint(parent, true, now)).toBeUndefined();
		expect(personaHint(null, true, now)).toBeUndefined();
	});
});
