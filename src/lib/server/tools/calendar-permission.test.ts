import { describe, expect, it, vi } from 'vitest';

vi.mock('#lib/server/log.ts', () => import('#lib/server/log.mock.ts'));
vi.mock('#lib/server/auth.ts', () => ({ auth: {} }));
vi.mock('#lib/server/db/index.ts', () => ({ db: {} }));
const { isPermissionError } = await import('./calendar');

describe('isPermissionError', () => {
	it("spots Google's missing-scope answer and nothing else", () => {
		expect(
			isPermissionError({ code: 403, message: 'Request had insufficient authentication scopes.' })
		).toBe(true);
		expect(isPermissionError({ code: 403, message: 'Rate Limit Exceeded' })).toBe(false);
		expect(
			isPermissionError({ code: 409, message: 'The requested identifier already exists.' })
		).toBe(false);
		expect(isPermissionError(undefined)).toBe(false);
	});
});
