import { afterEach, describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { learningBlock, learningPath, logLearning, readLearning } from './learning';

let root = '';
const fresh = () => (root = mkdtempSync(join(tmpdir(), 'learning-')));
afterEach(() => root && rmSync(root, { recursive: true, force: true }));

describe('learning log', () => {
	it('keeps one line per topic, newest first, updated in place', () => {
		fresh();
		logLearning('Kid1', 'fractions', 'placement done', new Date('2026-12-18T01:00:00Z'), root);
		logLearning('Kid1', 'volcanoes', 'how lava forms', new Date('2026-12-18T02:00:00Z'), root);
		logLearning(
			'Kid1',
			'Fractions',
			'2 of 5 parts,\nstopped at adding',
			new Date('2026-12-19T01:00:00Z'),
			root
		);
		expect(readLearning('Kid1', root)).toEqual([
			'- Fractions · 2 of 5 parts, stopped at adding · 2026-12-19',
			'- volcanoes · how lava forms · 2026-12-18'
		]);
	});

	it('is per person, and reads into a prompt only when there is something', () => {
		fresh();
		expect(learningBlock('Kid2', root)).toBe('');
		expect(learningBlock(null, root)).toBe('');
		logLearning(
			'Kid2',
			'french verbs',
			'present tense done',
			new Date('2026-12-18T01:00:00Z'),
			root
		);
		expect(learningBlock('Kid2', root)).toMatch(/Kid2 has been learning[\s\S]*french verbs/);
		expect(readLearning('Kid1', root)).toEqual([]);
	});

	it('keeps paths inside the folder', () => {
		expect(learningPath('../Kid 1', '/r')).toBe('/r/kid-1/learning.md');
		expect(() => learningPath('../..', '/r')).toThrow();
	});
});
