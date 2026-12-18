import { describe, expect, it, vi } from 'vitest';
import type { JobRecord } from '#lib/server/scheduler.ts';
import type { DeployStatus } from '#lib/server/version.ts';

vi.mock('#lib/server/log.ts', () => import('#lib/server/log.mock.ts'));
vi.mock('#lib/server/db/index.ts', () => ({ db: {} }));
vi.mock('#lib/server/scheduler.ts', () => ({ JOBS: [], recentRuns: () => [] }));
vi.mock('#lib/server/calendar-requests.ts', () => ({ pendingRequests: async () => [] }));
vi.mock('#lib/server/channels/index.ts', () => ({ channelStatuses: () => [] }));
vi.mock('#lib/server/agent/history.ts', () => ({ spentToday: () => 0 }));
vi.mock('#lib/server/agent/loop.ts', () => ({ DAILY_COST_USD: 2 }));
vi.mock('#lib/server/version.ts', () => ({ getDeployStatus: async () => ({}) }));
vi.mock('#lib/server/cache.ts', () => ({ withTtl: (_: string, fn: unknown) => fn }));

const { sourceState, needsYou, headline, whenText } = await import('./admin-status');

const at = (s: string) => new Date(`2026-12-18T${s}:00+11:00`);
const run = (time: string, status: JobRecord['status'], error?: string): JobRecord => ({
	at: at(time),
	status,
	durationMs: 100,
	...(error ? { error } : {})
});

describe('sourceState', () => {
	it('is red exactly when the job has an open alert', () => {
		const runs = [run('10:05', 'error', 'TfNSW 502'), run('10:00', 'ok')];
		expect(sourceState('Buses', runs, true)).toMatchObject({
			tone: 'bad',
			note: 'TfNSW 502',
			lastOk: at('10:00')
		});
		expect(sourceState('Buses', runs, false)).toMatchObject({
			tone: 'warn',
			note: 'last run failed'
		});
		expect(sourceState('Buses', [run('10:00', 'ok')], false)).toMatchObject({
			tone: 'ok',
			lastOk: at('10:00')
		});
	});

	it('flags runs that were all skipped, and a job that has not run', () => {
		const stuck = run(
			'10:05',
			'skipped',
			'skipped: the previous run is still going after its timeout'
		);
		expect(sourceState('Feeds', [stuck], false)).toMatchObject({ tone: 'warn', note: stuck.error });
		expect(sourceState('Feeds', [run('10:05', 'skipped'), run('10:00', 'ok')], false).tone).toBe(
			'ok'
		);
		expect(sourceState('Feeds', [], false)).toMatchObject({ tone: 'off', note: 'not run yet' });
	});
});

const deploy = (over: Partial<DeployStatus> = {}): DeployStatus => ({
	commit: 'abc1234',
	latest: 'abc1234',
	state: 'up-to-date',
	behind: 0,
	...over
});

describe('needsYou and headline', () => {
	it('lists open alerts, waiting cards and a deploy that is behind', () => {
		const items = needsYou({
			alerts: [{ text: 'Printer: paper out', openedAt: at('09:00') }],
			cards: [{ requester: 'Kid1', events: ['• Sat 20 Dec 09:00 Swim', '• Sun 21 Dec Swim'] }],
			deploy: deploy({ state: 'behind', behind: 2 })
		});
		expect(items.map((i) => i.title)).toEqual([
			'Printer: paper out',
			'Calendar card waiting for a 👍',
			'The box is 2 commits behind'
		]);
		expect(items[1].detail).toBe('Kid1 asked for 2 events: Sat 20 Dec 09:00 Swim …');
		expect(headline(items, 2)).toEqual({ tone: 'bad', text: '3 things need you' });
	});

	it('is all good only when nothing waits and a channel runs', () => {
		const none = needsYou({ alerts: [], cards: [], deploy: deploy() });
		expect(headline(none, 2)).toEqual({ tone: 'ok', text: 'All good' });
		expect(headline(none, 0).tone).toBe('off');
		const one = needsYou({
			alerts: [],
			cards: [{ requester: 'Kid1', events: ['Swim'] }],
			deploy: deploy()
		});
		expect(headline(one, 2)).toEqual({ tone: 'warn', text: '1 thing needs you' });
	});
});

describe('whenText', () => {
	it('names today and tomorrow, else the weekday, in Sydney time', () => {
		const now = new Date('2026-12-18T10:00:00+11:00'); // a Friday
		expect(whenText(new Date('2026-12-18T15:00:00+11:00'), now)).toBe('Today 15:00');
		expect(whenText(new Date('2026-12-19T06:45:00+11:00'), now)).toBe('Tomorrow 06:45');
		expect(whenText(new Date('2026-12-21T18:00:00+11:00'), now)).toBe('Mon 18:00');
		expect(whenText(new Date('2026-12-28T18:00:00+11:00'), now)).toBe('Mon, 28 Dec 18:00');
	});
});
