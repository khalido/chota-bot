import { describe, expect, it } from 'vitest';
import { memoryTool } from './memory';

const call = async (context: Record<string, unknown>) =>
	(await memoryTool.execute!(
		{ command: 'view', path: '/memories' } as never,
		{
			toolCallId: 't',
			messages: [],
			context
		} as never
	)) as unknown as Record<string, unknown>;

describe('memory tool', () => {
	it('works only in a one-to-one chat with a known family member', async () => {
		expect(await call({ isDM: false, sender: 'Kid1' })).toHaveProperty('error');
		expect(await call({ isDM: true, sender: null })).toHaveProperty('error');
		expect(await call({})).toHaveProperty('error');
	});
});
