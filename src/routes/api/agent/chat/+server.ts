/**
 * POST /api/agent/chat — streaming agent endpoint for the admin chat UI
 * (and the future kiosk takeover view + Telegram handler).
 *
 * Receives a `messages` array of UIMessages from `@ai-sdk/svelte`'s `Chat`
 * class and streams back a UI message stream produced by `chotaAgent`. The
 * agent's own `prepareCall` rebuilds the system prompt fresh on every
 * request (today's date + snapshot), so no extra wiring is needed here.
 */
import { error } from '@sveltejs/kit';
import { createAgentUIStreamResponse } from 'ai';
import { chotaAgent } from '#lib/server/agent/index.ts';
import { personaHint } from '#lib/server/agent/prompts.ts';
import { findMember } from '#lib/server/config.ts';
import type { RequestHandler } from './$types';

// Auth lives in hooks.server.ts (adminEmails guard); this is just a sanity
// cap so a runaway client can't feed the model an unbounded history.
const MAX_MESSAGES = 100;

export const POST: RequestHandler = async ({ request }) => {
	const body = (await request.json().catch(() => null)) as {
		messages?: unknown[];
		/** One per open test-chat page, so a skill (the tutor) can carry over turns. */
		sessionId?: string;
		/** "Ask as": who the test message is from, and whether it's the group. */
		as?: { name?: string; group?: boolean };
	} | null;
	const messages = body?.messages;
	if (!Array.isArray(messages) || messages.length === 0 || messages.length > MAX_MESSAGES) {
		error(400, 'messages must be a non-empty array of at most 100 items');
	}
	// "Ask as" adds only the note a real message from that person would carry
	// (kid, group). No asker goes in, so the tools that need one (reminders,
	// calendar_add, the house) still refuse: a test reminder can't land on a
	// kid's phone. TickTick list edits don't check the asker and do go through.
	const member = body?.as?.name ? findMember(body.as.name) : undefined;
	const hint = body?.as ? personaHint(member ?? null, !body.as.group) : undefined;
	const last = messages.at(-1) as { role?: string; parts?: { type: string; text?: string }[] };
	if (hint && last?.role === 'user' && Array.isArray(last.parts))
		last.parts = [...last.parts, { type: 'text', text: hint }];

	return createAgentUIStreamResponse({
		agent: chotaAgent,
		uiMessages: messages,
		// Prefixed so a test chat's skill row can never be a family chat's.
		...(typeof body?.sessionId === 'string' && /^[\w-]{8,64}$/.test(body.sessionId)
			? { options: { sessionId: `admin:${body.sessionId}` } }
			: {})
	});
};
