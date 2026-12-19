import type { RequestHandler } from './$types';
import { listContent, refuse } from '#lib/server/content-api.ts';

/** `?cursor=&tag=&limit=&include_text=1`: see docs/jaldi.md. */
export const GET: RequestHandler = async ({ request, url }) => {
	const no = refuse(request);
	if (no) return no;
	const p = url.searchParams;
	const limit = p.get('limit');
	try {
		return Response.json(
			await listContent({
				cursor: p.get('cursor'),
				tag: p.get('tag'),
				limit: limit ? Number(limit) || undefined : undefined,
				includeText: p.get('include_text') === '1'
			})
		);
	} catch (err) {
		return Response.json({ error: (err as Error).message }, { status: 400 });
	}
};
