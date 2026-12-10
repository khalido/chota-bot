/**
 * Feed fetching and judging never overlap (KO, 9 Dec): `feed-refresh` and
 * `feed-judge` both run through this, so a judge run that starts during a
 * fetch waits for it and judges the whole batch. The `news` tool only reads
 * and doesn't take it.
 */
import { makeLock } from '#lib/server/lock.ts';

export const withFeeds = makeLock();
