/**
 * `skill`: switch a skill (`agent/skills/`) on or off for this chat, and save
 * its notes so it carries over to later messages and days. The chat comes from
 * the call, never from the model.
 */
import { tool } from 'ai';
import { z } from 'zod';
import {
	MAX_STATE,
	SKILLS,
	findSkill,
	saveSkillState,
	startSkill,
	stopSkill
} from '#lib/server/agent/skills.ts';

export const skillTool = tool({
	description:
		"Switch a skill on or off for this chat, or save its notes. action=start with name (one of the skills in the prompt) when what they asked fits its description; the skill's instructions come back, follow them from now on. action=save with state: the skill's notes (topic, progress map, what they found hard), replacing the last ones. action=stop when the skill says to stop or they ask.",
	inputSchema: z.object({
		action: z.enum(['start', 'save', 'stop']),
		name: z.string().optional().describe('The skill, for action=start.'),
		state: z
			.string()
			.max(MAX_STATE)
			.optional()
			.describe('For action=save: the full notes, replacing the saved ones.')
	}),
	contextSchema: z.object({ sessionId: z.string().optional(), isDM: z.boolean().optional() }),
	execute: async ({ action, name, state }, { context }) => {
		const sessionId = context?.sessionId;
		if (!sessionId) return { error: 'Skills work in a family chat, not here.' };
		if (action === 'start') {
			// A skill runs for the whole chat, so one kid's lesson would take over the family group.
			if (context?.isDM === false)
				return { error: 'Skills run in a one-to-one chat. Ask them to message chota directly.' };
			const skill = name ? findSkill(name) : undefined;
			if (!skill)
				return {
					error: `No skill "${name ?? ''}". Skills: ${SKILLS.map((s) => s.name).join(', ')}`
				};
			startSkill(sessionId, skill.name);
			return { started: skill.name, instructions: skill.body };
		}
		if (action === 'save') {
			if (!state?.trim()) return { error: 'Give the notes to save in state.' };
			return saveSkillState(sessionId, state.trim())
				? { saved: true }
				: { error: 'No skill is on in this chat; start one first.' };
		}
		return stopSkill(sessionId) ? { stopped: true } : { error: 'No skill was on.' };
	}
});
