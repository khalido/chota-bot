import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/server/db/index.ts', () => ({ db: {} }));
const { labelFor } = await import('./admin-chats');

describe('labelFor', () => {
	it('names a direct chat after the person, and a group as the family group', () => {
		expect(labelFor('person:Kid1/main')).toEqual({ label: 'Kid1', kind: 'direct' });
		expect(labelFor('group:wa:120@g.us/main')).toEqual({ label: 'Family group', kind: 'group' });
		expect(labelFor('chat:tg:42/main')).toEqual({ label: 'Chat', kind: 'other' });
	});
});
