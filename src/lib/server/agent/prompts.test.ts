import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/server/log.ts', () => import('#lib/server/log.mock.ts'));
const { kidHint } = await import('./prompts');

describe('kidHint', () => {
	it('gives the age from the birth year, and works without one', () => {
		const now = new Date('2026-12-18T10:00:00+11:00');
		expect(kidHint('Kid1', 2014, now)).toMatch(/^\[Kid1, about 12 is a kid\./);
		expect(kidHint('Kid2', undefined, now)).toMatch(/^\[Kid2 is a kid\./);
		expect(kidHint('Kid1', 2014, now)).toMatch(/family-friendly/);
	});
});
