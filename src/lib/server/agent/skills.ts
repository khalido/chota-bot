/**
 * Skills: instruction sets the agent switches on for one chat, such as the
 * tutor. Each is a `skills/<name>/SKILL.md` with a `name` and `description`
 * header, the shape agentskills.io and the AI SDK's HarnessAgent use, so a
 * skill moves to another agent unchanged. chota's `ToolLoopAgent` has no
 * skills setting, so this file does the little it needs:
 *
 * - every prompt lists the skills, one line each (`skillsBlock`);
 * - the `skill` tool starts one for the chat, saves its notes, stops it;
 * - while one is on, its full text and saved notes go into that chat's prompt.
 */
import { eq } from 'drizzle-orm';
import { parse } from 'yaml';
import { db } from '#lib/server/db/index.ts';
import { chatSkill } from '#lib/server/db/chat.schema.ts';

export interface Skill {
	name: string;
	description: string;
	/** The instructions, header and HTML comments removed. */
	body: string;
}

/** A skill left untouched this long is switched off, so a forgotten lesson doesn't take over the chat. */
export const STALE_MS = 14 * 24 * 60 * 60 * 1000;

/** The longest notes a skill may save: a progress map and a few lines. */
export const MAX_STATE = 2000;

/** Parse one SKILL.md. Throws on a missing header, so a broken file fails loudly at start. */
export function parseSkill(file: string, raw: string): Skill {
	const m = /^---\n([\s\S]*?)\n---\n([\s\S]*)$/.exec(raw);
	if (!m) throw new Error(`${file}: no --- header`);
	const head = parse(m[1]) as { name?: unknown; description?: unknown };
	if (typeof head.name !== 'string' || typeof head.description !== 'string')
		throw new Error(`${file}: the header needs name and description`);
	const body = m[2].replace(/<!--[\s\S]*?-->/g, '').trim();
	return { name: head.name, description: head.description.trim(), body };
}

const files = import.meta.glob('./skills/*/SKILL.md', {
	query: '?raw',
	import: 'default',
	eager: true
}) as Record<string, string>;

export const SKILLS: Skill[] = Object.entries(files)
	.map(([file, raw]) => parseSkill(file, raw))
	.sort((a, b) => a.name.localeCompare(b.name));

export const findSkill = (name: string) => SKILLS.find((s) => s.name === name);

/** The chat's active skill and its notes, or null. */
export function activeSkill(
	sessionId: string,
	now = new Date()
): { skill: Skill; state: string } | null {
	const row = db.select().from(chatSkill).where(eq(chatSkill.sessionId, sessionId)).get();
	if (row && now.getTime() - row.updatedAt.getTime() > STALE_MS) {
		stopSkill(sessionId);
		return null;
	}
	const skill = row && findSkill(row.skill);
	return skill ? { skill, state: row.state } : null;
}

/** Switch `name` on for the chat (replacing any other), keeping no old notes. */
export function startSkill(sessionId: string, name: string, now = new Date()): void {
	db.insert(chatSkill)
		.values({ sessionId, skill: name, state: '', startedAt: now, updatedAt: now })
		.onConflictDoUpdate({
			target: chatSkill.sessionId,
			set: { skill: name, state: '', startedAt: now, updatedAt: now }
		})
		.run();
}

/** Save the active skill's notes. False when no skill is on. */
export function saveSkillState(sessionId: string, state: string, now = new Date()): boolean {
	const r = db
		.update(chatSkill)
		.set({ state, updatedAt: now })
		.where(eq(chatSkill.sessionId, sessionId))
		.run();
	return r.changes > 0;
}

export function stopSkill(sessionId: string): boolean {
	return db.delete(chatSkill).where(eq(chatSkill.sessionId, sessionId)).run().changes > 0;
}

/**
 * The prompt's part about skills: the list, and for a chat with one on, its
 * instructions and saved notes. Empty when there are no skills.
 */
export function skillsBlock(sessionId: string | undefined): string {
	if (!SKILLS.length) return '';
	const list = SKILLS.map((s) => `- ${s.name}: ${s.description}`).join('\n');
	const parts = [
		`Skills you can switch on for this chat with the skill tool (action=start), only when the description fits what they asked:\n${list}`
	];
	const active = sessionId ? activeSkill(sessionId) : null;
	if (active) {
		parts.push(
			`The ${active.skill.name} skill is on in this chat. Follow it until it says to stop:\n\n${active.skill.body}`,
			active.state
				? `Its saved notes (update them with the skill tool, action=save):\n${active.state}`
				: 'Nothing saved yet: save the topic and progress map with action=save once you have them.'
		);
	}
	return parts.join('\n\n');
}
