/**
 * chotaAgent — the single ToolLoopAgent backing every LLM call in chota.
 *
 * Everything that wants an LLM (the live Telegram handler, the /admin/agent
 * chat, future job loops) imports from here. Nothing else in the
 * repo should import `ai` or `zod` directly — keep the model + tool
 * surface area in one place.
 *
 * The system prompt is composed per-call by `buildSystemPrompt()`
 * (see `./prompts.ts`) — static identity from `soul.md` + a style guide
 * + today's Sydney date + a one-screen snapshot of calendar + family
 * list. Rebuilding every call is wasteful for the static parts; when
 * prompt-caching lands we'll split it into a cacheable head + per-call
 * tail.
 *
 * Wide-event logging: `runAgent` wraps `chotaAgent.generate(...)` in one
 * `agent.run` event so PostHog/OTel sees token usage + step count +
 * outcome per invocation; `runAgentStream` does the same for the
 * streaming path (Telegram + the admin chat).
 */
import { ToolLoopAgent, type InferAgentUIMessage } from 'ai';
import { event } from '#lib/server/log.ts';
import { answerWhenDone, QUIET_TOOLS, STOP_WHEN, TURN_TIMEOUT } from './loop';
import { buildSystemPrompt } from './prompts';
import { skillsBlock } from './skills';
import { learningBlock } from '#lib/server/learning.ts';
import { memoryIndex } from '#lib/server/memory.ts';
import { turnStats } from './turns';
import { weatherTool } from './tools/weather';
import { calendarTool } from './tools/calendar';
import { calendarAddTool } from './tools/calendar-add';
import { z } from 'zod';
import { savedTool, saveTool } from './tools/content';
import { AskerSchema } from '#lib/server/tools/content.ts';
import { ticktickAddTool, ticktickDoneTool, ticktickTool } from './tools/ticktick';
import { busTool } from './tools/bus';
import { choresTool } from './tools/chores';
import { schoolDatesTool, schoolDayTool } from './tools/school';
import { calcTool } from './tools/calc';
import { bookTool } from './tools/books';
import { titleInfoTool, watchIdeasTool } from './tools/tmdb';
import { volleyballTool } from './tools/volleyball';
import { newsTool } from './tools/news';
import { webFetchTool, webSearchTool } from './tools/web';
import { musicControlTool, musicNowTool, musicPlayTool } from './tools/spotify';
import { announceTool } from './tools/speech';
import { scheduleTool } from './tools/schedule';
import { airconTool, homeStatusTool } from './tools/home';
import { tvTool } from './tools/tv';
import { skillTool } from './tools/skill';
import { memoryTool } from './tools/memory';

export {
	changedSomething,
	describeChatError,
	EMPTY_REPLY,
	failureMessage,
	OVER_BUDGET
} from './errors';

/** Default model — AI Gateway slug. Swap to bench other providers (use the
 *  highest version available from `curl https://ai-gateway.vercel.sh/v1/models`). */
export const MODEL = 'deepseek/deepseek-v4.1-flash-fast';

export const chotaAgent = new ToolLoopAgent({
	id: 'chota',
	model: MODEL,
	// Reasoning is handled opportunistically: the Telegram thinking-block renders
	// any `reasoning-*` stream parts the model emits (provider-agnostic, SDK
	// built-in) and just shows tool status / "Thinking…" otherwise. We do NOT
	// force provider-specific thinking config (e.g. Gemini's `thinkingConfig`
	// `includeThoughts`) — keeps this clean across model swaps (GLM, etc.). If a
	// model needs a flag to emit thoughts, bake it into a model alias, not here.
	// `instructions` is unused at construction — `prepareCall` overrides
	// it with the freshly-composed system prompt on every call.
	// Per call: who is asking, from the channel router (never the model). The
	// save/saved tools get it as their context; the admin chat sends none.
	// `sessionId` is the opaque chat session id: AI Gateway keeps a conversation
	// on one provider with it, instead of a fingerprint of its first message,
	// which our rolling history window would keep changing.
	callOptionsSchema: z
		.object({ asker: AskerSchema.optional(), sessionId: z.string().optional() })
		.optional(),
	prepareCall: async ({ options, ...settings }) => ({
		...settings,
		// The skills list, and the chat's active skill with its notes (./skills.ts).
		// A quiet turn can't call the skill tool, so it gets no skills block.
		instructions: [
			await buildSystemPrompt(),
			options?.asker?.quiet ? '' : skillsBlock(options?.sessionId),
			// What this person has been learning: their own one-to-one chats only.
			options?.asker?.isDM ? learningBlock(options.asker.sender) : '',
			options?.asker?.isDM && !options.asker.quiet ? memoryIndex(options.asker.sender) : ''
		]
			.filter(Boolean)
			.join('\n\n'),
		toolsContext: {
			save: { asker: options?.asker },
			saved: { asker: options?.asker },
			announce: { asker: options?.asker },
			music_control: { asker: options?.asker },
			music_play: { asker: options?.asker },
			schedule: { asker: options?.asker },
			calendar_add: { asker: options?.asker },
			aircon: { asker: options?.asker },
			tv: { asker: options?.asker },
			skill: {
				sessionId: options?.sessionId,
				isDM: options?.asker?.isDM,
				sender: options?.asker?.sender
			},
			memory: { isDM: options?.asker?.isDM, sender: options?.asker?.sender }
		},
		// A quiet turn gets the list tools only (see QUIET_TOOLS).
		...(options?.asker?.quiet ? { activeTools: [...QUIET_TOOLS] } : {}),
		...(options?.sessionId
			? { providerOptions: { gateway: { sessionId: options.sessionId } } }
			: {})
	}),
	timeout: TURN_TIMEOUT,
	// A hard step cap, and the last step answers without tools (see ./loop.ts).
	stopWhen: STOP_WHEN,
	prepareStep: answerWhenDone,
	toolsContext: {
		save: {},
		saved: {},
		announce: {},
		music_control: {},
		music_play: {},
		calendar_add: {},
		schedule: {},
		aircon: {},
		tv: {},
		skill: {},
		memory: {}
	},
	tools: {
		weather: weatherTool,
		calendar: calendarTool,
		calendar_add: calendarAddTool,
		ticktick: ticktickTool,
		ticktick_add: ticktickAddTool,
		ticktick_done: ticktickDoneTool,
		bus: busTool,
		chores: choresTool,
		school_day: schoolDayTool,
		school_dates: schoolDatesTool,
		calc: calcTool,
		title_info: titleInfoTool,
		watch_ideas: watchIdeasTool,
		book: bookTool,
		volleyball: volleyballTool,
		news: newsTool,
		save: saveTool,
		saved: savedTool,
		music_now: musicNowTool,
		music_control: musicControlTool,
		music_play: musicPlayTool,
		announce: announceTool,
		schedule: scheduleTool,
		home_status: homeStatusTool,
		aircon: airconTool,
		tv: tvTool,
		skill: skillTool,
		memory: memoryTool,
		// AI Gateway's own web tools — work with any model (see tools/web.ts).
		web_search: webSearchTool,
		web_fetch: webFetchTool
	}
});

/** UIMessage type for the typed `useChat` admin chat + Telegram handlers. */
export type ChotaAgentUIMessage = InferAgentUIMessage<typeof chotaAgent>;

/** Tokens, steps and cost onto a run's wide event. v7: `usage` aggregates across
 *  steps (`totalUsage` is deprecated). */
function recordRun(
	ev: ReturnType<typeof event>,
	usage: { inputTokens?: number; outputTokens?: number },
	steps: Parameters<typeof turnStats>[0]
) {
	ev.set('tokens_in', usage.inputTokens ?? 0)
		.set('tokens_out', usage.outputTokens ?? 0)
		.set('steps', steps.length);
	const { costUsd } = turnStats(steps);
	if (costUsd !== null) ev.set('cost_usd', costUsd);
}

/**
 * Thin wrapper around `chotaAgent.generate(...)` that emits one
 * `agent.run` wide event per call. Pass through whatever generate
 * accepts; bring your own prompt or messages.
 */
export async function runAgent(args: Parameters<typeof chotaAgent.generate>[0]) {
	const ev = event('agent', 'run {model}', { model: MODEL });
	try {
		const result = await chotaAgent.generate(args);
		recordRun(ev, result.usage, result.steps);
		ev.done();
		return result;
	} catch (err) {
		ev.fail(err);
		throw err;
	}
}

/**
 * The reply to show and keep: the last step's text, or, when the last step
 * wrote nothing (it ended on tools), what earlier steps wrote. Every channel
 * and the router use this, so "empty" means the same everywhere. Rejects if
 * the run failed.
 */
export async function finalText(result: {
	text: PromiseLike<string>;
	steps: PromiseLike<readonly { text: string }[]>;
}): Promise<string> {
	const last = (await result.text).trim();
	if (last) return last;
	return (await result.steps)
		.map((s) => s.text.trim())
		.filter(Boolean)
		.join('\n\n');
}

/** The resolved result of `chotaAgent.stream(...)` — exposes `fullStream`
 *  (typed tool-call + text-delta parts), `textStream`, `usage`, `steps`. */
export type ChotaStreamResult = Awaited<ReturnType<typeof chotaAgent.stream>>;

/**
 * Streaming sibling of `runAgent`. Starts `chotaAgent.stream(...)`, hands the
 * whole stream result to `consume` (so the consumer can read `fullStream` for
 * tool-call / text parts — e.g. the Telegram Rich-Message streamer that shows a
 * "thinking" block while tools run), and emits the same `agent.run` wide event
 * once the caller has drained the stream — usage + steps are only final after
 * consumption. Observability stays here so callers just render.
 */
export async function runAgentStream(
	args: Parameters<typeof chotaAgent.stream>[0],
	consume: (result: ChotaStreamResult) => Promise<void>
) {
	const ev = event('agent', 'run {model}', { model: MODEL, mode: 'stream' });
	try {
		const result = await chotaAgent.stream(args);
		await consume(result);
		recordRun(ev, await result.usage, await result.steps);
		ev.done();
		return result;
	} catch (err) {
		ev.fail(err);
		throw err;
	}
}
