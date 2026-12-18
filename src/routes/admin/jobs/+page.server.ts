import { desc } from 'drizzle-orm';
import { fail } from '@sveltejs/kit';
import cronstrue from 'cronstrue';
import { JOBS, recentRuns } from '#lib/server/scheduler.ts';
import { clearAlert, raiseAlert } from '#lib/server/alerts.ts';
import { sourceState, whenText } from '#lib/server/admin-status.ts';
import { db } from '#lib/server/db/index.ts';
import { alert } from '#lib/server/db/schema.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * Jobs that only fetch data or check something, so running one early does
 * nothing a person would notice. Prints, the TV, reminders and backups run on
 * their schedule (or from their own page), never from a button here.
 */
const RUNNABLE = /-(refresh|check|prune|judge|digest)$/;

const ORDER = { bad: 0, warn: 1, ok: 2, off: 3 } as const;

function schedule(pattern: string): string {
	try {
		return cronstrue.toString(pattern, { use24HourTimeFormat: true });
	} catch {
		return pattern;
	}
}

export const load: PageServerLoad = async () => {
	const now = new Date();
	const alerts = db.select().from(alert).orderBy(desc(alert.openedAt)).limit(20).all();
	const open = new Set(alerts.filter((a) => a.status === 'open').map((a) => a.key));

	const jobs = JOBS.map((j) => {
		const runs = recentRuns(j.name, 20);
		const state = sourceState(j.name, runs, open.has(`job:${j.name}`));
		const next = j.cron.nextRun();
		return {
			name: j.name,
			pattern: j.pattern,
			schedule: schedule(j.pattern),
			tone: state.tone,
			note: state.note,
			running: j.cron.isBusy(),
			runnable: RUNNABLE.test(j.name),
			next: next ? whenText(next, now) : null,
			last: runs[0] ?? null,
			runs
		};
	}).sort((a, b) => ORDER[a.tone] - ORDER[b.tone] || a.name.localeCompare(b.name));

	return {
		jobs,
		openAlerts: alerts.filter((a) => a.status === 'open'),
		recentAlerts: alerts.filter((a) => a.status === 'resolved').slice(0, 5),
		now
	};
};

export const actions: Actions = {
	/** Sends a ⚠️ then a ✅ through the real channel — proves delivery end to end. */
	testAlert: async () => {
		const sent = await raiseAlert('test', 'Test alert from /admin/jobs');
		await clearAlert('test', { recovered: 'Test alert cleared' });
		return { sent };
	},

	/** Run a data-only job now (RUNNABLE), and wait for it. */
	run: async ({ request }) => {
		const name = String((await request.formData()).get('name') ?? '');
		const job = JOBS.find((j) => j.name === name);
		if (!job || !RUNNABLE.test(name))
			return fail(400, { ran: name, error: 'not a job you can run here' });
		if (job.cron.isBusy()) return fail(409, { ran: name, error: 'already running' });
		const started = Date.now();
		await job.cron.trigger();
		const [last] = recentRuns(name, 1);
		// Jobs that store only runs that did something leave no row for an idle run.
		if (!last || last.at.getTime() < started) return { ran: name, status: 'nothing to do' };
		return { ran: name, status: last.status, error: last.error };
	}
};
