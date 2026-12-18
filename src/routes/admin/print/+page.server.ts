import cronstrue from 'cronstrue';
import {
	FAMILY_RECIPIENT,
	getAutoPrintRecipients,
	getRecipients
} from '#lib/server/print/sections.ts';
import { JOBS, recentRuns } from '#lib/server/scheduler.ts';
import { whenText } from '#lib/server/admin-status.ts';
import { db } from '#lib/server/db/index.ts';
import { alert } from '#lib/server/db/schema.ts';
import { and, eq } from 'drizzle-orm';
import type { PageServerLoad } from './$types';

/** A print job's schedule in words: "06:45, Monday through Friday". */
function when(name: string): string {
	const p = JOBS.find((j) => j.name === name)?.pattern;
	return p ? cronstrue.toString(p, { use24HourTimeFormat: true }).replace(/^At /, '') : '';
}

export const load: PageServerLoad = async () => {
	const now = new Date();
	const auto = new Set(getAutoPrintRecipients());
	const morningWhen = when('morning-print');
	const weekendWhen = when('weekend-print');
	const sheets = [
		...getRecipients().map((who) => ({
			who: who.toLowerCase(),
			label: who[0].toUpperCase() + who.slice(1),
			kind: auto.has(who.toLowerCase()) ? `Brief, printed ${morningWhen}` : 'Brief, on request'
		})),
		{ who: FAMILY_RECIPIENT, label: 'Family', kind: `Weekend sheet, printed ${weekendWhen}` }
	];
	const printer = db
		.select()
		.from(alert)
		.where(and(eq(alert.key, 'printer'), eq(alert.status, 'open')))
		.get();
	// The weekday briefs and the Friday weekend sheet: latest run and soonest next.
	const prints = JOBS.filter((j) => j.name === 'morning-print' || j.name === 'weekend-print');
	const last = prints
		.map((j) => recentRuns(j.name, 1)[0])
		.filter(Boolean)
		.sort((a, b) => b.at.getTime() - a.at.getTime())[0];
	const next = prints
		.map((j) => j.cron.nextRun())
		.filter((d): d is Date => !!d)
		.sort((a, b) => a.getTime() - b.getTime())[0];
	return {
		sheets,
		printer: printer ? printer.text : 'Printer ready',
		printerOk: !printer,
		lastPrint: last ? { at: last.at, status: last.status } : null,
		next: next ? whenText(next, now) : null,
		now
	};
};
