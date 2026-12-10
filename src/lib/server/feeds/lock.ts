/**
 * Feed fetching, judging and digests never overlap (KO, 9 Dec): `feed-refresh`,
 * `feed-judge` and `feed-digest` all run through this, so a judge run that
 * starts during a fetch waits for it and judges the whole batch. The `news` tool only reads
 * and doesn't take it.
 */
import { makeLock } from '#lib/server/lock.ts';

export const withFeeds = makeLock();
