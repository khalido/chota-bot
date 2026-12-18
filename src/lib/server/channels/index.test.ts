import { describe, expect, it, vi } from 'vitest';
import type { Incoming } from './types';

vi.mock('./telegram', () => ({ telegramChannel: () => null }));
vi.mock('./whatsapp', () => ({ whatsappChannel: () => null }));
vi.mock('./triage', () => ({ triage: vi.fn(), triageHint: vi.fn() }));
vi.mock('#lib/server/agent/index.ts', () => ({ runAgentStream: vi.fn() }));
vi.mock('#lib/server/agent/history.ts', () => ({}));
vi.mock('#lib/server/agent/prompts.ts', () => ({
	GROUP_HINT: '[group]',
	kidHint: (name: string, born?: number) => `[kid ${name} ${born ?? '?'}]`
}));
vi.mock('#lib/server/log.ts', () => import('#lib/server/log.mock.ts'));

const { followsBot, shouldAnswer, turnHint } = await import('./index');

const now = new Date('2026-10-16T09:00:00+11:00').getTime();
const msg = (over: Partial<Incoming> = {}): Incoming => ({
	threadId: 'wa:120@g.us',
	channel: 'whatsapp',
	messageId: 'm1',
	person: null,
	senderName: 'Parent1',
	text: 'what is on today',
	isDM: false,
	isMention: false,
	catchUp: false,
	sentAt: new Date(now),
	...over
});

describe('shouldAnswer', () => {
	it('answers DMs and mentions, not other group chatter', () => {
		expect(shouldAnswer(msg({ isDM: true }), now)).toBe(true);
		expect(shouldAnswer(msg({ isMention: true }), now)).toBe(true);
		expect(shouldAnswer(msg(), now)).toBe(false);
	});

	it('answers a catch-up message only while it is recent', () => {
		const late = (mins: number) =>
			msg({ isDM: true, catchUp: true, sentAt: new Date(now - mins * 60_000) });
		expect(shouldAnswer(late(5), now)).toBe(true);
		expect(shouldAnswer(late(30), now)).toBe(false);
	});

	it('ignores empty text', () => {
		expect(shouldAnswer(msg({ isDM: true, text: '  ' }), now)).toBe(false);
	});
});

describe('followsBot', () => {
	it('needs the bot in the last two lines', () => {
		const bot = 'chota (bot): Added the book';
		expect(followsBot(['Parent1: [photo]', bot])).toBe(true);
		expect(followsBot([bot, 'Parent2: nice'])).toBe(true);
		expect(followsBot([bot, 'Parent2: nice', 'Parent1: dinner?'])).toBe(false);
		expect(followsBot([])).toBe(false);
	});
});

describe('turnHint', () => {
	const kid = { name: 'Kid1', role: 'kid' as const, aliases: [], born: 2014 };
	const parent = { name: 'Parent1', role: 'parent' as const, aliases: [] };

	it('adds the kid hint for a kid, in a DM or a group, and nothing for a parent DM', () => {
		expect(turnHint(msg({ isDM: true, person: kid }))).toBe('[kid Kid1 2014]');
		expect(turnHint(msg({ person: kid }))).toBe('[group]\n[kid Kid1 2014]');
		expect(turnHint(msg({ person: parent }))).toBe('[group]');
		expect(turnHint(msg({ isDM: true, person: parent }))).toBeUndefined();
	});

	it('uses the triage note alone on a quiet turn', () => {
		expect(turnHint(msg({ person: kid, triage: { hint: '[quiet]' } }))).toBe('[quiet]');
	});
});
