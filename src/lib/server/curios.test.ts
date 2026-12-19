import { describe, expect, it } from 'vitest';
import { byDay } from './curios';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { lastPuzzle, pickPuzzle, prevSchoolDay, shortAnswer } from './puzzles';

describe('byDay', () => {
	it('walks the list one a day, so nothing repeats until all have come up', () => {
		const pool = ['a', 'b', 'c'];
		const picks = ['2026-12-19', '2026-12-20', '2026-12-21', '2026-12-22'].map((d) =>
			byDay(pool, d)
		);
		expect(new Set(picks.slice(0, 3)).size).toBe(3);
		expect(picks[3]).toBe(picks[0]);
		expect(byDay(pool, '2025-06-01')).toMatch(/[abc]/);
		expect(() => byDay([], '2026-12-19')).toThrow();
	});
});

describe('puzzle helpers', () => {
	it('gives Monday the Friday before, and a weekday the day before', () => {
		expect(prevSchoolDay('2026-12-21')).toBe('2026-12-18');
		expect(prevSchoolDay('2026-12-23')).toBe('2026-12-22');
	});

	it('keeps an answer to its first sentence', () => {
		expect(shortAnswer("He's playing Monopoly. His token landed on a hotel.")).toBe(
			"He's playing Monopoly."
		);
		expect(shortAnswer('7 players. Every left arm is broken (4) or sound (3).')).toBe('7 players.');
		expect(shortAnswer('x'.repeat(300))).toHaveLength(140);
	});
});

describe('remembered puzzle days', () => {
	it('answers the puzzle that was picked, and keeps a day fixed once chosen', () => {
		const dir = mkdtempSync(join(tmpdir(), 'puzzle-days-'));
		const file = join(dir, 'days.json');
		try {
			const friday = pickPuzzle(new Date('2026-12-18T01:00:00Z'), file);
			expect(pickPuzzle(new Date('2026-12-18T05:00:00Z'), file).question).toBe(friday.question);
			expect(lastPuzzle(new Date('2026-12-21T01:00:00Z'), file).question).toBe(friday.question);
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});
