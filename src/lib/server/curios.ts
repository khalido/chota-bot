/**
 * The sibling curios repo's datasets (`../curios/dist/*.json`), and the one
 * rule for picking a daily item. curios is cloned next to chota-bot and
 * `deploy.sh` pulls it on every deploy; the path is relative to the repo root,
 * which is `process.cwd()` under both `vite dev` and the systemd unit.
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { ymdDiffDays } from '#lib/time.ts';

const cache = new Map<string, unknown>();

/** One dist file, parsed once per process (a deploy restarts the app). */
export function readCurios<T>(file: string): T {
	if (!cache.has(file))
		cache.set(
			file,
			JSON.parse(readFileSync(resolve(process.cwd(), '../curios/dist', file), 'utf8'))
		);
	return cache.get(file) as T;
}

/** Counting starts here; any fixed day works. */
const EPOCH = '2026-01-01';

/**
 * The item for a Sydney day: walks the list in order, one a day, so every
 * item comes up before any repeats. The same all day, for every reprint.
 */
export function byDay<T>(pool: readonly T[], ymd: string): T {
	if (!pool.length) throw new Error('nothing to pick from');
	const n = ymdDiffDays(EPOCH, ymd) % pool.length;
	return pool[(n + pool.length) % pool.length];
}
