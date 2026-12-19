/**
 * The kids' DID YOU KNOW: one sourced fact a day from curios
 * (`dist/facts.json`, each under ~140 characters, two receipt lines).
 * Replaced the bootprint.space API (planets only, a call per print) on 19 Dec 2026.
 */
import { byDay, readCurios } from '#lib/server/curios.ts';
import { sydneyYMD } from '#lib/time.ts';

export interface Fact {
	fact: string;
	category: string;
	rating: 'kids' | 'family' | 'mature' | 'unrated';
	lang?: string;
	source: string;
	source_url: string;
}

/** Facts fit for the kids' sheet, in curios's order. */
export const kidsFacts = () =>
	readCurios<Fact[]>('facts.json').filter((f) => f.rating !== 'mature');

/** The day's fact; the same for every sheet and reprint that day. */
export function pickFact(now: Date = new Date()): Fact {
	return byDay(kidsFacts(), sydneyYMD(now));
}
