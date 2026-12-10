import { describe, expect, it } from 'vitest';
import { makeLock } from './lock.ts';

describe('makeLock', () => {
	it('runs work one at a time, in order, and carries on after a failure', async () => {
		const lock = makeLock();
		const seen: string[] = [];
		const step = (name: string, ms: number, fail = false) =>
			lock(async () => {
				seen.push(`${name} start`);
				await new Promise((r) => setTimeout(r, ms));
				seen.push(`${name} end`);
				if (fail) throw new Error(name);
				return name;
			});
		const a = step('a', 20, true);
		const b = step('b', 1);
		await expect(a).rejects.toThrow('a');
		await expect(b).resolves.toBe('b');
		expect(seen).toEqual(['a start', 'a end', 'b start', 'b end']);
	});
});
