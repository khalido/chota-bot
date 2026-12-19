import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

describe('tool schemas', () => {
	it('use no z.tuple: Gemini rejects the JSON schema it makes, failing every chat', () => {
		const dir = 'src/lib/server/agent/tools';
		const bad = readdirSync(dir)
			.filter((f) => f.endsWith('.ts') && !f.endsWith('.test.ts'))
			.filter((f) => readFileSync(join(dir, f), 'utf8').includes('z.tuple('));
		expect(bad).toEqual([]);
	});
});
