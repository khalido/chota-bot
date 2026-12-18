import { chatLines, listChats } from '#lib/server/admin-chats.ts';
import { spentToday } from '#lib/server/agent/history.ts';
import { readLearning } from '#lib/server/learning.ts';
import { readFolder } from '#lib/server/memory.ts';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = async ({ url }) => {
	const chats = listChats();
	const selected = url.searchParams.get('c') ?? chats[0]?.id ?? null;
	const current = chats.find((c) => c.id === selected);
	return {
		chats,
		selected,
		lines: selected ? chatLines(selected) : [],
		// A person's learning log (lib/server/learning.ts), shown above their chat.
		learning: current?.kind === 'direct' ? readLearning(current.label) : [],
		// Their memory folder (lib/server/memory.ts): parents can read what chota keeps.
		notes: current?.kind === 'direct' ? readFolder(current.label) : [],
		spentToday: spentToday(),
		now: new Date()
	};
};
