import { tabAttention } from '#lib/server/admin-status.ts';
import type { LayoutServerLoad } from './$types';

/** Who's signed in, and the dots on the tabs. The guard in hooks.server.ts already checked them. */
export const load: LayoutServerLoad = async ({ locals }) => ({
	user: locals.user ? { name: locals.user.name, email: locals.user.email } : null,
	attention: await tabAttention()
});
