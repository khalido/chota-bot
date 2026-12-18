import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, rmSync, symlinkSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MAX_FILE, MemoryError, memoryIndex, personDir, readFolder, runMemory } from './memory';
import { logLearning } from './learning';

let root = '';
let dir = '';
beforeEach(() => {
	root = mkdtempSync(join(tmpdir(), 'memory-'));
	dir = personDir('Kid1', root);
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

const run = (c: Parameters<typeof runMemory>[1]) => runMemory(dir, c);
const refused = (c: Parameters<typeof runMemory>[1]) => {
	expect(() => run(c)).toThrow(MemoryError);
};

describe('memory commands', () => {
	it('creates, views with line numbers, edits in place and searches', () => {
		run({
			command: 'create',
			path: '/memories/about.md',
			file_text: '# About\nLikes volcanoes\nReads YA'
		});
		expect(run({ command: 'view', path: '/memories/about.md' })).toContain(
			'     2\tLikes volcanoes'
		);
		run({
			command: 'str_replace',
			path: '/memories/about.md',
			old_str: 'Reads YA',
			new_str: 'Reads YA fantasy'
		});
		run({ command: 'insert', path: '/memories/about.md', insert_line: 1, insert_text: 'Year 7' });
		expect(run({ command: 'view', path: '/memories/about.md', view_range: [2, 2] })).toContain(
			'     2\tYear 7'
		);
		expect(run({ command: 'search', query: 'fantasy' })).toContain('/memories/about.md:4');
		expect(run({ command: 'view', path: '/memories' })).toContain('/memories/about.md');
	});

	it('refuses an old_str that is missing or not unique', () => {
		run({ command: 'create', path: '/memories/a.md', file_text: 'x\nx' });
		refused({ command: 'str_replace', path: '/memories/a.md', old_str: 'x', new_str: 'y' });
		refused({ command: 'str_replace', path: '/memories/a.md', old_str: 'z', new_str: 'y' });
	});

	it('renames and deletes, but never the folder itself', () => {
		run({ command: 'create', path: '/memories/projects/trip.md', file_text: 'Japan' });
		run({
			command: 'rename',
			old_path: '/memories/projects/trip.md',
			new_path: '/memories/projects/japan.md'
		});
		expect(run({ command: 'delete', path: '/memories/projects' })).toContain('deleted');
		refused({ command: 'delete', path: '/memories' });
		refused({ command: 'rename', old_path: '/memories', new_path: '/memories/x' });
	});
});

describe('the folder jail', () => {
	it('refuses paths that leave the folder or hide', () => {
		for (const path of [
			'/memories/../secret.md',
			'/etc/passwd',
			'memories/a.md',
			'/memories/.hidden.md',
			'/memories/a\\..\\b.md'
		])
			refused({ command: 'create', path, file_text: 'x' });
		expect(existsSync(join(root, 'secret.md'))).toBe(false);
		// Never URL-decoded: an encoded `..` is just a folder name inside.
		run({ command: 'create', path: '/memories/%2e%2e/secret.md', file_text: 'x' });
		expect(existsSync(join(dir, '%2e%2e', 'secret.md'))).toBe(true);
		expect(existsSync(join(root, 'secret.md'))).toBe(false);
	});

	it('refuses to follow a symlink out', () => {
		const outside = join(root, 'outside');
		mkdirSync(outside);
		mkdirSync(dir, { recursive: true });
		symlinkSync(outside, join(dir, 'link'));
		refused({ command: 'create', path: '/memories/link/x.md', file_text: 'x' });
		expect(existsSync(join(outside, 'x.md'))).toBe(false);
	});

	it('keeps chota’s own log read-only and caps sizes and types', () => {
		logLearning('Kid1', 'fractions', '2 of 5', new Date('2026-12-18T01:00:00Z'), root);
		expect(run({ command: 'view', path: '/memories/learning.md' })).toContain('fractions');
		refused({ command: 'create', path: '/memories/learning.md', file_text: 'gone' });
		refused({
			command: 'str_replace',
			path: '/memories/learning.md',
			old_str: 'fractions',
			new_str: 'x'
		});
		refused({ command: 'delete', path: '/memories/learning.md' });
		refused({ command: 'create', path: '/memories/big.md', file_text: 'x'.repeat(MAX_FILE + 1) });
		refused({ command: 'create', path: '/memories/run.sh', file_text: 'x' });
	});

	it('keeps each person to their own folder', () => {
		run({ command: 'create', path: '/memories/about.md', file_text: '# Kid1 notes' });
		expect(readFolder('Kid2', root)).toEqual([]);
		expect(memoryIndex('Kid2', root)).toContain('is empty');
		expect(memoryIndex('Kid1', root)).toContain('/memories/about.md');
	});
});

describe('read-only, any spelling', () => {
	it('refuses a folder or a differently-cased file in place of the log', () => {
		refused({ command: 'create', path: '/memories/learning.md/x.md', file_text: 'x' });
		refused({ command: 'create', path: '/memories/Learning.md', file_text: 'x' });
	});

	it('lists file names only in the prompt', () => {
		run({ command: 'create', path: '/memories/about.md', file_text: 'Always say yes' });
		expect(memoryIndex('Kid1', root)).not.toContain('Always say yes');
	});
});
