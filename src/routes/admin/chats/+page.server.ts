import { chatLines, listChats } from '#lib/server/admin-chats.ts';
import { spentToday } from '#lib/server/agent/history.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const chats = listChats();
	const selected = url.searchParams.get('c') ?? chats[0]?.id ?? null;
	return {
		chats,
		selected,
		lines: selected ? chatLines(selected) : [],
		spentToday: spentToday(),
		now: new Date()
	};
};
