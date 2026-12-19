import { describe, expect, it } from 'vitest';
import { kidsFacts, pickFact } from './facts';
import { RECEIPT_MAX, receiptPuzzles } from './puzzles';

// Reads the real ../curios/dist files: a broken or moved dataset fails here, not on paper.
describe('curios datasets', () => {
	it('has facts that fit two receipt lines, each with a source', () => {
		const facts = kidsFacts();
		expect(facts.length).toBeGreaterThan(100);
		for (const f of facts) {
			expect(f.fact.length).toBeLessThanOrEqual(140);
			expect(f.source_url).toMatch(/^https?:\/\//);
		}
		expect(pickFact(new Date('2026-12-21T00:00:00Z')).fact).toBeTruthy();
	});

	it('has puzzles that fit the box, each with an answer', () => {
		const pool = receiptPuzzles();
		expect(pool.length).toBeGreaterThan(100);
		expect(pool.every((p) => p.question.length <= RECEIPT_MAX && p.answer)).toBe(true);
	});
});
