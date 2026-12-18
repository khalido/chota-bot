/**
 * Emoji for "what the bot is doing", from yaad's tool reactions
 * (~/code/yaad/yaad/agent/hooks.py TOOL_EMOJIS). WhatsApp shows them as a
 * reaction on the person's message while the agent works — its stand-in for
 * Telegram's live thinking line. WhatsApp accepts any emoji; Telegram only
 * its default set, so a Telegram user would need yaad's _TG_REACTION_MAP.
 */
import { WRITE_DONE } from '#lib/server/agent/errors.ts';
export const THINKING = '🤔';
export const FAILED = '💔';
const DEFAULT = '⚙️';

const TOOL_EMOJI: Record<string, string> = {
	weather: '🌤️',
	calendar: '📅',
	calendar_add: '🗓️',
	ticktick: '📋',
	ticktick_add: '✍️',
	ticktick_done: '✅',
	bus: '🚌',
	chores: '🧹',
	school_day: '🏫',
	school_dates: '🏫',
	calc: '🧮',
	title_info: '🎬',
	watch_ideas: '🍿',
	book: '📚',
	volleyball: '🏐',
	news: '📰',
	save: '💾',
	music_now: '🎵',
	music_control: '🎛️',
	music_play: '🎶',
	announce: '📢',
	schedule: '⏰',
	home_status: '🏠',
	aircon: '❄️',
	tv: '📺',
	saved: '🗂️',
	web_search: '🔍',
	web_fetch: '🌐'
};

export const toolEmoji = (tool: string) => TOOL_EMOJI[tool] ?? DEFAULT;

/** Tools that change something — the only ones a quiet turn shows. */
export const WRITE_TOOLS = new Set(Object.keys(WRITE_DONE));
