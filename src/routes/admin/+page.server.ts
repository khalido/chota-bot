import { adminStatus } from '#lib/server/admin-status.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async () => ({ status: await adminStatus() });
