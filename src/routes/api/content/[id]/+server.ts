import type { RequestHandler } from './$types';
import { getContent, refuse } from '#lib/server/content-api.ts';

export const GET: RequestHandler = async ({ request, params }) => {
	const no = refuse(request);
	if (no) return no;
	const item = await getContent(Number(params.id));
	return item ? Response.json(item) : Response.json({ error: 'not found' }, { status: 404 });
};
