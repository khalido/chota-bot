/**
 * `/admin/chats`: the family's conversations with chota, to read what was
 * asked and what it did. Admin only; never on a public route.
 */
import { desc, eq, max, sql, count, sum } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { chatMessage, chatSession } from '#lib/server/db/chat.schema.ts';
import type { ToolPart } from '#lib/server/agent/turns.ts';

export interface ChatSummary {
	id: string;
	/** "Kid1", "Family group", "Chat". */
	label: string;
	kind: 'direct' | 'group' | 'other';
	channel: 'telegram' | 'whatsapp' | null;
	/** Who spoke in it (a group has several). */
	people: string[];
	messages: number;
	costUsd: number;
	lastAt: Date;
	closed: boolean;
}

/** "person:Kid1/main" → Kid1, direct; "group:…" → a group. */
export function labelFor(key: string): { label: string; kind: ChatSummary['kind'] } {
	const m = /^person:(.+)\/[^/]+$/.exec(key);
	if (m) return { label: m[1], kind: 'direct' };
	if (key.startsWith('group:')) return { label: 'Family group', kind: 'group' };
	return { label: 'Chat', kind: 'other' };
}

/** The most recently active conversations, newest first. */
export function listChats(limit = 40): ChatSummary[] {
	const rows = db
		.select({
			id: chatSession.id,
			key: chatSession.key,
			closedAt: chatSession.closedAt,
			lastAt: max(chatMessage.createdAt),
			messages: count(chatMessage.id),
			costUsd: sum(chatMessage.costUsd),
			people: sql<string | null>`group_concat(distinct ${chatMessage.sender})`,
			/** The latest message's channel: a person's chat spans WhatsApp and Telegram. */
			channel: sql<
				string | null
			>`(select m2.channel from chat_message m2 where m2.session_id = ${chatSession.id} and m2.channel is not null order by m2.id desc limit 1)`
		})
		.from(chatSession)
		.innerJoin(chatMessage, eq(chatMessage.sessionId, chatSession.id))
		.groupBy(chatSession.id)
		.orderBy(desc(max(chatMessage.createdAt)))
		.limit(limit)
		.all();
	return rows.map((r) => ({
		id: r.id,
		...labelFor(r.key),
		channel: (r.channel as ChatSummary['channel']) ?? null,
		people: r.people ? r.people.split(',') : [],
		messages: r.messages,
		costUsd: Number(r.costUsd ?? 0),
		lastAt: r.lastAt ?? new Date(0),
		closed: r.closedAt !== null
	}));
}

export interface ChatLine {
	id: number;
	role: 'user' | 'assistant';
	sender: string | null;
	content: string;
	/** Tools the reply used, by name, with whether each worked. */
	tools: { name: string; ok: boolean }[];
	costUsd: number | null;
	model: string | null;
	error: string | null;
	at: Date;
}

/** One conversation's last messages, oldest first. */
export function chatLines(sessionId: string, limit = 120): ChatLine[] {
	return db
		.select()
		.from(chatMessage)
		.where(eq(chatMessage.sessionId, sessionId))
		.orderBy(desc(chatMessage.id))
		.limit(limit)
		.all()
		.reverse()
		.map((r) => ({
			id: r.id,
			role: r.role,
			sender: r.sender,
			content: r.content,
			tools: r.parts
				? (JSON.parse(r.parts) as ToolPart[]).map((p) => ({ name: p.name, ok: p.status === 'ok' }))
				: [],
			costUsd: r.costUsd,
			model: r.model,
			error: r.error,
			at: r.createdAt
		}));
}
