/**
 * What `/admin` shows on its first screen: what needs a parent, what runs
 * next, how fresh each source is, the chat channels, today's chat, the box.
 *
 * Admin only. `/api/health` is public on the LAN, so nothing here goes there:
 * alert text and chat counts carry family names.
 *
 * The rules are plain functions (`sourceState`, `needsYou`, `headline`) so a
 * test pins them; `adminStatus()` only reads the rows and calls them.
 */
import os from 'node:os';
import { statfsSync } from 'node:fs';
import { and, asc, eq, gte, isNotNull, sql } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { alert } from '#lib/server/db/alert.schema.ts';
import { chatMessage } from '#lib/server/db/chat.schema.ts';
import { userJob } from '#lib/server/db/userjob.schema.ts';
import { JOBS, recentRuns, type JobRecord } from '#lib/server/scheduler.ts';
import { pendingRequests } from '#lib/server/calendar-requests.ts';
import { channelStatuses } from '#lib/server/channels/index.ts';
import type { Tone } from '#lib/server/channels/types.ts';
import { withTtl } from '#lib/server/cache.ts';
import { spentToday } from '#lib/server/agent/history.ts';
import { DAILY_COST_USD } from '#lib/server/agent/loop.ts';
import { getDeployStatus, type DeployStatus } from '#lib/server/version.ts';
import {
	sydneyDateMedium,
	sydneyDayOfWeek,
	sydneyHHMM,
	sydneyMidnight,
	sydneyYMD,
	ymdAddDays,
	ymdDiffDays
} from '#lib/time.ts';

/** "Is the box behind?" runs `git fetch`; cached so /admin doesn't wait on GitHub every visit. */
const deployStatus = withTtl('deploy-status', getDeployStatus, { ttl: 5 * 60_000 });

/** The refresh job behind each source the family sees, in display order. */
export const SOURCES = [
	{ job: 'weather-refresh', label: 'Weather' },
	{ job: 'bus-refresh', label: 'Buses' },
	{ job: 'calendar-refresh', label: 'Family calendar' },
	{ job: 'ticktick-refresh', label: 'TickTick lists' },
	{ job: 'sentral-refresh', label: 'School (Sentral)' },
	{ job: 'feed-refresh', label: 'Feeds' },
	{ job: 'volleyball-refresh', label: 'Volleyball draw' },
	{ job: 'schoolterms-refresh', label: 'School terms' },
	{ job: 'tv-refresh', label: 'TV board' }
] as const;

/** The scheduled things the family notices, for "Next up". */
export const FAMILY_JOBS: Record<string, string> = {
	'morning-print': 'Morning sheets',
	'weekend-print': 'Weekend family sheet',
	'tv-morning': 'TV board on',
	'tv-morning-off': 'TV board off'
};

export type { Tone };

export interface SourceState {
	label: string;
	tone: Tone;
	/** When it last refreshed without an error. */
	lastOk?: Date;
	/** Why it isn't ok, in a few words. */
	note?: string;
}

/**
 * One source. Red exactly when its job has an open alert, so the dot, the
 * "Needs you" list and the headline agree (each job alerts on its own
 * `alertAfter`). Amber when the latest run failed or every recent run was
 * skipped (stale fires, or a run stuck past its timeout). No "missed a run":
 * jobs that store only runs that did something (the TV board) would look
 * missed all day; `scheduler.missedRuns` covers the prints.
 */
export function sourceState(label: string, runs: JobRecord[], alerted: boolean): SourceState {
	const lastOk = runs.find((r) => r.status === 'ok')?.at;
	const latest = runs.find((r) => r.status !== 'skipped');
	if (alerted) return { label, tone: 'bad', lastOk, note: latest?.error ?? 'failing' };
	if (!runs.length) return { label, tone: 'off', note: 'not run yet' };
	if (!latest) return { label, tone: 'warn', note: runs[0].error ?? 'skipped' };
	if (latest.status === 'error') return { label, tone: 'warn', lastOk, note: 'last run failed' };
	return { label, tone: 'ok', lastOk };
}

export interface NeedsYouItem {
	tone: 'warn' | 'bad';
	title: string;
	detail?: string;
	since?: Date;
}

/** Everything waiting on a parent: one list feeds both the headline and the card. */
export function needsYou(input: {
	alerts: { text: string; openedAt: Date }[];
	cards: { requester: string; events: string[]; createdAt?: Date }[];
	deploy: DeployStatus;
}): NeedsYouItem[] {
	const items: NeedsYouItem[] = input.alerts.map((a) => ({
		tone: 'bad',
		title: a.text,
		since: a.openedAt
	}));
	for (const c of input.cards) {
		const n = c.events.length;
		items.push({
			tone: 'warn',
			title: `Calendar card waiting for a 👍`,
			detail: `${c.requester} asked for ${n} event${n === 1 ? '' : 's'}: ${(c.events[0] ?? '').replace(/^•\s*/, '')}${n > 1 ? ' …' : ''}`,
			since: c.createdAt
		});
	}
	if (input.deploy.state === 'behind') {
		const b = input.deploy.behind;
		items.push({
			tone: 'warn',
			title: `The box is ${b} commit${b === 1 ? '' : 's'} behind`,
			detail: 'bun run deploy'
		});
	}
	return items;
}

/** The status line at the top. */
export function headline(
	items: NeedsYouItem[],
	channelsRunning: number
): { tone: Tone; text: string } {
	if (items.length) {
		const tone = items.some((i) => i.tone === 'bad') ? 'bad' : 'warn';
		return {
			tone,
			text: `${items.length} thing${items.length === 1 ? '' : 's'} need${items.length === 1 ? 's' : ''} you`
		};
	}
	if (!channelsRunning) return { tone: 'off', text: 'All quiet, no chat channels running here' };
	return { tone: 'ok', text: 'All good' };
}

/** "Today 15:00", "Tomorrow 06:45", "Fri 18:00": when something runs next. */
export function whenText(at: Date, now: Date): string {
	const day = sydneyYMD(at);
	const label =
		day === sydneyYMD(now)
			? 'Today'
			: day === ymdAddDays(sydneyYMD(now), 1)
				? 'Tomorrow'
				: ymdDiffDays(sydneyYMD(now), day) < 7
					? sydneyDayOfWeek(at)
					: sydneyDateMedium(at);
	return `${label} ${sydneyHHMM(at)}`;
}

/** Messages from each person since midnight, most first. */
function chatToday(now: Date): { sender: string; count: number }[] {
	return db
		.select({ sender: chatMessage.sender, count: sql<number>`count(*)` })
		.from(chatMessage)
		.where(
			and(
				eq(chatMessage.role, 'user'),
				isNotNull(chatMessage.sender),
				gte(chatMessage.createdAt, sydneyMidnight(now))
			)
		)
		.groupBy(chatMessage.sender)
		.orderBy(sql`count(*) desc`)
		.all()
		.map((r) => ({ sender: r.sender ?? '', count: r.count }));
}

function diskUsed(path: string): number | undefined {
	try {
		const s = statfsSync(path);
		return 1 - s.bavail / s.blocks;
	} catch {
		return undefined;
	}
}

export async function adminStatus(now = new Date()) {
	const jobs = new Map(JOBS.map((j) => [j.name, j]));

	const alerts = db.select().from(alert).where(eq(alert.status, 'open')).all();
	const alerted = new Set(alerts.map((a) => a.key));
	const sources = SOURCES.filter((s) => jobs.has(s.job)).map((s) =>
		sourceState(s.label, recentRuns(s.job, 5), alerted.has(`job:${s.job}`))
	);

	const next = [
		...Object.entries(FAMILY_JOBS)
			.filter(([name]) => jobs.has(name))
			.map(([name, label]) => ({ at: jobs.get(name)!.cron.nextRun(now), what: label })),
		...db
			.select()
			.from(userJob)
			.where(and(eq(userJob.enabled, true), isNotNull(userJob.nextRunAt)))
			.orderBy(asc(userJob.nextRunAt))
			.limit(3)
			.all()
			.map((j) => ({ at: j.nextRunAt, what: `Reminder for ${j.owner}: ${j.text}` }))
	]
		.filter((n): n is { at: Date; what: string } => !!n.at)
		.sort((a, b) => a.at.getTime() - b.at.getTime())
		.slice(0, 5)
		.map((n) => ({ when: whenText(n.at, now), what: n.what }));

	const [{ value: deploy }, cards] = await Promise.all([deployStatus(), pendingRequests()]);
	const items = needsYou({ alerts, cards, deploy });
	const channels = channelStatuses();
	const reminders =
		db
			.select({ n: sql<number>`count(*)` })
			.from(userJob)
			.where(eq(userJob.enabled, true))
			.get()?.n ?? 0;

	return {
		headline: headline(items, channels.length),
		needsYou: items,
		next,
		sources,
		channels,
		chat: { today: chatToday(now), spent: spentToday(now), cap: DAILY_COST_USD, reminders },
		box: {
			uptimeS: os.uptime(),
			memUsed: 1 - os.freemem() / os.totalmem(),
			load: os.loadavg()[0],
			cpus: os.cpus().length,
			diskUsed: diskUsed('data')
		},
		deploy,
		now
	};
}

export type AdminStatus = Awaited<ReturnType<typeof adminStatus>>;

/**
 * Dots on the admin tabs: how many things on each tab need a parent. Cheap
 * (two small queries, no git fetch), so every admin page can load it.
 */
export async function tabAttention(): Promise<{ overview: number; jobs: number }> {
	const keys = db
		.select({ key: alert.key })
		.from(alert)
		.where(eq(alert.status, 'open'))
		.all()
		.map((a) => a.key);
	const cards = (await pendingRequests()).length;
	return {
		overview: keys.length + cards,
		jobs: keys.filter((k) => k.startsWith('job:')).length
	};
}
