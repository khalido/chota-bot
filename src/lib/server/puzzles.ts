/**
 * The daily puzzle, from curios (`dist/puzzles.json`): sourced puzzles, each
 * with an answer. The sheets print the question, and the next school day's
 * sheet prints the answer. The TV board shows the same puzzle.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';
import { byDay, readCurios } from '#lib/server/curios.ts';
import { sydneyDayOfWeek, sydneyNoon, sydneyYMD, ymdAddDays } from '#lib/time.ts';

export interface Puzzle {
	question: string;
	answer: string;
	category: string;
	/** Audience rating from curios — ordered kids < family < mature, plus unrated. */
	rating: 'kids' | 'family' | 'mature' | 'unrated';
	source: string;
	source_url?: string;
	/** Optional credit for puzzles drawn from a tradition (e.g. 'Tolkien-style'). */
	attribution?: string;
	lang?: string;
}

/** The most a question may run and still fit the receipt's box (about seven lines). */
export const RECEIPT_MAX = 320;

/** Puzzles that fit the receipt, in curios's order. Longer ones stay in curios for screens. */
export const receiptPuzzles = () =>
	readCurios<Puzzle[]>('puzzles.json').filter((p) => p.question.length <= RECEIPT_MAX);

/**
 * Which puzzle each day got, by question: `data/puzzle-days.json`. A curios
 * update can change the pool, and with it what `byDay` picks; this keeps a
 * day's puzzle fixed once chosen, so the next sheet answers the one printed.
 */
const DAYS = 'data/puzzle-days.json';
const KEEP_DAYS = 60;

function readDays(file: string): Record<string, string> {
	try {
		return JSON.parse(readFileSync(file, 'utf8')) as Record<string, string>;
	} catch {
		return {};
	}
}

/** A remembered question, if curios still has it. */
const known = (question: string | undefined) =>
	question ? readCurios<Puzzle[]>('puzzles.json').find((p) => p.question === question) : undefined;

/** The day's puzzle: the same for every sheet, reprint and the TV that day. */
export function pickPuzzle(now: Date = new Date(), file = DAYS): Puzzle {
	const ymd = sydneyYMD(now);
	const days = readDays(file);
	const kept = known(days[ymd]);
	if (kept) return kept;
	const p = byDay(receiptPuzzles(), ymd);
	const next = Object.fromEntries(
		Object.entries({ ...days, [ymd]: p.question })
			.sort(([a], [b]) => b.localeCompare(a))
			.slice(0, KEEP_DAYS)
	);
	try {
		mkdirSync(dirname(file), { recursive: true });
		writeFileSync(file, JSON.stringify(next, null, '\t'));
	} catch {
		// Can't remember it: today still prints; tomorrow's answer falls back to byDay.
	}
	return p;
}

/** The weekday before `ymd`: Monday's is Friday. Sheets print Mon–Fri. */
export function prevSchoolDay(ymd: string): string {
	let d = ymdAddDays(ymd, -1);
	while (['Sat', 'Sun'].includes(sydneyDayOfWeek(sydneyNoon(d)))) d = ymdAddDays(d, -1);
	return d;
}

/**
 * An answer's opening sentence: curios answers explain the reasoning
 * (median ~200 characters), and the first sentence is the answer itself.
 */
export function shortAnswer(answer: string, max = 140): string {
	const first = answer.trim().match(/^.+?[.!?](?=\s|$)/)?.[0] ?? answer.trim();
	return first.length <= max ? first : `${first.slice(0, max - 1).trimEnd()}…`;
}

/** The puzzle the last sheet printed, so this one can give its answer. */
export function lastPuzzle(now: Date = new Date(), file = DAYS): Puzzle {
	const prev = prevSchoolDay(sydneyYMD(now));
	return known(readDays(file)[prev]) ?? byDay(receiptPuzzles(), prev);
}
