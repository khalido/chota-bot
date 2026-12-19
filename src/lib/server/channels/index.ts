/**
 * The channel router — everything about a conversation that isn't transport.
 * Adapters (Telegram now, WhatsApp next) deliver allowlisted messages as
 * `Incoming`; this decides whether to answer, queues one turn per session,
 * keeps history, runs the agent and hands the stream back to the adapter.
 * Design: docs/agent.md §Channels.
 */
import {
	changedSomething,
	describeChatError,
	failureMessage,
	EMPTY_REPLY,
	OVER_BUDGET,
	finalText,
	runAgentStream
} from '#lib/server/agent/index.ts';
import { personaHint } from '#lib/server/agent/prompts.ts';
import type { Asker } from '#lib/server/tools/content.ts';
import {
	appendMessage,
	loadHistory,
	loadRows,
	newTurnId,
	openSession,
	QUIET_PREFIX,
	sessionKeyFor,
	spentToday
} from '#lib/server/agent/history.ts';
import { DAILY_COST_USD } from '#lib/server/agent/loop.ts';
import { clearAlert, raiseAlert } from '#lib/server/alerts.ts';
import { type StepLike, toolParts, turnStats } from '#lib/server/agent/turns.ts';
import { LRUCache } from 'lru-cache';
import { event, logErr } from '#lib/server/log.ts';
import { transcribeAudio } from '#lib/server/transcribe.ts';
import { pdfText, saveFile } from './files';
import { ThreadQueue } from './queue';
import { photoIsActionable, triage, triageHint } from './triage';
import { telegramChannel } from './telegram';
import { whatsappChannel } from './whatsapp';
import type { Channel, ChannelName, ChannelStatus, Incoming, Outgoing } from './types';
import { onCardReaction, setDeliver } from '#lib/server/calendar-requests.ts';

const SCOPE = 'channels';
/** A message delivered late (after a reconnect) is answered only if newer than this. */
const CATCH_UP_MS = 10 * 60_000;

interface Turn {
	channel: Channel;
	m: Incoming;
}

// Shared via globalThis so a dev reload of this module can stop the previous
// sockets and pollers before starting new ones (see bootChannels).
declare global {
	var __chotaChannels: Channel[] | undefined;
}
if (!globalThis.__chotaChannels) globalThis.__chotaChannels = [];
const channels: Channel[] = globalThis.__chotaChannels;
const queue = new ThreadQueue<Turn>(runTurn);

/**
 * What a reply is replying to, for the model: "tag this aside" under one of
 * chota's "Saved …" messages names the item. Data, not instructions: quotes
 * and brackets are dropped so the text can't close the note and fake a hint.
 */
export function replyNote(m: Pick<Incoming, 'replyTo'>): string {
	const r = m.replyTo;
	const text = r?.text
		.replace(/["[\]]/g, '')
		.replace(/\s+/g, ' ')
		.trim();
	if (!r || !text) return '';
	const who = r.fromBot ? 'your earlier message' : 'an earlier message';
	return `[Replying to ${who}: "${text}"]`;
}

/** The note on this turn's message: a triage note, else the group and kid hints. */
export function turnHint(m: Incoming, now = new Date()): string | undefined {
	if (m.triage) return m.triage.hint;
	return personaHint(m.person, m.isDM, now);
}

/** Should the bot answer this at all? */
export function shouldAnswer(m: Incoming, now = Date.now()): boolean {
	if (!m.text.trim() && !m.media) return false;
	if (!m.isDM && !m.isMention) return false;
	if (m.catchUp && now - m.sentAt.getTime() > CATCH_UP_MS) return false;
	return true;
}

/** The last few lines of each group, for the triage judgment's context —
 *  the bot's own replies included, so Jev can tell a follow-up to the bot. */
const recentLines = new Map<string, string[]>();
const RECENT = 6;
const BOT_LINE = 'chota (bot)';
/** A bot reply is clipped in the context: Jev needs the topic, not the essay. */
const BOT_CLIP = 300;

/** A group's recent lines; after a restart, seeded from stored history (the
 *  addressed turns — quiet replies were never shown, so they're left out). */
function recentFor(m: Incoming): string[] {
	let lines = recentLines.get(m.threadId);
	if (!lines) {
		// Raw rows, not loadHistory: its model-shaped window rewrites leading bot rows.
		lines = loadRows(openSession(sessionKeyFor(m)), RECENT)
			// A tool-only run said nothing, so it mustn't count as the bot speaking.
			.filter((h) => h.content && !(h.role === 'assistant' && h.content.startsWith(QUIET_PREFIX)))
			.map((h) => (h.role === 'user' ? h.content : botLine(h.content)));
		recentLines.set(m.threadId, lines);
	}
	return lines;
}

function remember(m: Incoming, line: string) {
	recentLines.set(m.threadId, [...recentFor(m), line].slice(-RECENT));
}

/** A follow-up needs the bot to have spoken in the last two lines — a code
 *  check on top of Jev, since a wrong reply in the group is the costly mistake. */
export const followsBot = (recent: string[]) =>
	recent.slice(-2).some((line) => line.startsWith(`${BOT_LINE}:`));

const botLine = (reply: string) =>
	`${BOT_LINE}: ${reply.length > BOT_CLIP ? `${reply.slice(0, BOT_CLIP)}…` : reply}`;

/** Untagged group messages go to Jev — WhatsApp only for now. */
const triages = (m: Incoming) => m.channel === 'whatsapp' && !m.isDM && !m.catchUp;

/** For an untagged photo: Jev can't see images, so the agent decides, quietly. */
const PHOTO_HINT =
	"[A photo posted in the group, not addressed to you. If it's an event flyer, school notice, schedule or something to buy, act on it with your tools (a dated Family reminder with the details in its note, a list item). Nobody sees your reply in the group, only a reaction, so keep it to a few words. Otherwise do nothing.]";

function accept(channel: Channel, m: Incoming): Promise<void> {
	// Not awaited by the adapter: a turn in one chat mustn't hold up the rest.
	route(channel, m).catch((err) => logErr(SCOPE, `routing failed (${m.threadId})`, err));
	return Promise.resolve();
}

/** Message ids seen lately, in memory. WhatsApp can deliver a message again
 *  after a reconnect; without this the same "print …" could run twice. (A
 *  process restart empties it; the catch-up window covers that case.) */
const seen = new LRUCache<string, true>({ max: 2000, ttl: 6 * 60 * 60_000 });

async function route(channel: Channel, incoming: Incoming): Promise<void> {
	// An id-less message can't be told apart from the next one, so it isn't deduped.
	const key = incoming.messageId
		? `${incoming.channel}:${incoming.threadId}:${incoming.messageId}`
		: undefined;
	if (key && seen.has(key)) return;
	if (key) seen.set(key, true);
	try {
		await routeOnce(channel, incoming);
	} catch (err) {
		// A message that failed before it was queued (a download or transcription
		// blip) may come again after a reconnect: let it through then.
		if (key) seen.delete(key);
		throw err;
	}
}

/** Largest document read (the file is fetched whole and parsed in-process). */
const MAX_DOC_BYTES = 20 * 1024 * 1024;

async function routeOnce(channel: Channel, incoming: Incoming): Promise<void> {
	// Changed in place, never copied: Telegram finds its reply context by this
	// object (a WeakMap in telegram.ts), so a copy would lose it.
	const m = incoming;
	const addressed = shouldAnswer(m);
	const triaged = !addressed && triages(m);
	// A voice note is a typed message once transcribed; it then takes the
	// same path (answered, or triaged by Jev in the group).
	if ((addressed || triaged) && m.media?.kind === 'audio') {
		const audio = await m.media.download();
		const path = await saveFile(m.threadId, m.messageId, m.media.mimetype, audio);
		const said = await transcribeAudio(audio);
		if (!said) return;
		const attachment = { kind: 'voice' as const, path, mimetype: m.media.mimetype, text: said };
		Object.assign(m, { text: `[voice note] ${said}`, media: undefined, attachment });
	}
	// A document is read only when sent to the bot: kept, and the file left for
	// the save tool. History keeps a short line; the text rides on this turn only.
	if (addressed && m.media?.kind === 'document') {
		if ((m.media.size ?? 0) > MAX_DOC_BYTES) {
			await channel.send(m.threadId, {
				markdown: 'That file is over 20 MB, too big for me to open.'
			});
			return;
		}
		const data = await m.media.download();
		const { mimetype, fileName } = m.media;
		const path = await saveFile(m.threadId, m.messageId, mimetype, data, fileName);
		const text =
			mimetype === 'application/pdf'
				? await pdfText(data).catch((err) => {
						logErr(SCOPE, `couldn't read PDF ${fileName ?? ''} (${m.threadId})`, err);
						return '';
					})
				: '';
		const attachment = { kind: 'document' as const, path, mimetype, fileName, text };
		const line = `[document: ${fileName ?? 'file'}]`;
		Object.assign(m, { text: m.text ? `${m.text}\n${line}` : line, media: undefined, attachment });
	}
	const recent = m.isDM ? [] : recentFor(m);
	if (!m.isDM) remember(m, asHistoryLine(m));

	// One turn per session at a time, so someone's WhatsApp and Telegram
	// messages can't run at once in their one chat.
	const key = sessionKeyFor(m);
	if (addressed) return void queue.push(key, { channel, m });
	if (!triaged) return;
	// Quiet turns get their own queue key, so they never merge with a message
	// someone addressed to the bot (which must get its reply).
	const quietKey = `${key}#quiet`;
	if (m.media?.kind === 'image') {
		const image = await m.media.download();
		if (!(await photoIsActionable(image, m.media.mimetype, m.text))) return;
		Object.assign(m, {
			media: { ...m.media, download: async () => image },
			triage: { hint: PHOTO_HINT }
		});
		return void queue.push(quietKey, { channel, m });
	}
	if (!m.text.trim()) return;
	const hit = await triage(m, recent);
	if (!hit) return;
	// A follow-up to the bot is answered like a tagged message.
	if (hit.reply) {
		if (followsBot(recent)) void queue.push(key, { channel, m });
		return;
	}
	m.triage = { hint: triageHint(hit) };
	void queue.push(quietKey, { channel, m });
}

/** How much of a document's text the agent sees in the turn (all of it is saved). */
const DOC_CHARS = 8_000;
const docText = (text?: string) =>
	text
		? `[document text]\n${text.slice(0, DOC_CHARS)}${text.length > DOC_CHARS ? '\n[…cut]' : ''}`
		: '[No text could be read from the document.]';

/** Kids read the family group: answers there stay short and plain. */

/** A message's text as stored. A photo is marked, not kept. */
const storedText = (m: Incoming) => `${m.media?.kind === 'image' ? '[photo] ' : ''}${m.text}`;

const senderOf = (m: Incoming) => m.person?.name ?? m.senderName;

/** A line of a group's recent context, naming its sender. */
const asHistoryLine = (m: Incoming) => `${senderOf(m)}: ${storedText(m)}`.trimEnd();

/** Write a run's one assistant row: its reply, tool calls and numbers. Called
 *  for a failed run too: a tool may have changed something, and its finished
 *  steps were paid for. */
function keepRun(
	sessionId: string,
	turnId: string,
	steps: readonly StepLike[],
	channel: Incoming['channel'],
	text: string,
	error?: string
) {
	appendMessage(sessionId, turnId, 'assistant', text, {
		channel,
		parts: toolParts(steps),
		run: turnStats(steps),
		error
	});
}

async function runTurn(latest: Turn, skipped: Turn[]): Promise<void> {
	const { channel, m } = latest;
	const ev = event(SCOPE, 'turn', {
		channel: channel.name,
		thread: m.threadId,
		skipped: skipped.length || undefined
	});
	const stopTyping = channel.typing(m);
	const turnId = newTurnId();
	const steps: StepLike[] = [];
	/** Write tools that changed something, noted as each one finishes. */
	const wrote: string[] = [];
	let sessionId: string | undefined;
	try {
		// Record the user message(s), load the recent window, stream the reply,
		// then record the reply with its tool calls and the run's numbers.
		// Messages that arrived mid-turn go in first, in order.
		sessionId = openSession(sessionKeyFor(m));
		for (const { m: t } of [...skipped, latest]) {
			appendMessage(sessionId, turnId, 'user', storedText(t), {
				sender: senderOf(t),
				channel: t.channel
			});
		}
		// The house's daily agent budget: past it, say so (unless nobody asked) and
		// alert the admin once. The alert clears on the next turn under budget.
		if (spentToday() >= DAILY_COST_USD) {
			await raiseAlert(
				'agent:daily-cost',
				`The chat agent passed today's US$${DAILY_COST_USD} limit. It answers again after midnight.`
			);
			if (!m.triage) await channel.send(m.threadId, { markdown: OVER_BUDGET }).catch(() => {});
			keepRun(sessionId, turnId, [], m.channel, m.triage ? '' : OVER_BUDGET, 'over-budget');
			ev.done();
			return;
		}
		await clearAlert('agent:daily-cost');
		const messages = loadHistory(sessionId);
		// This turn's own extras ride on the last message only — a triage note
		// and the photo itself. History keeps the text line.
		const last = messages.at(-1);
		const hint = turnHint(m);
		// A file sent just before (and merged into this turn) still counts.
		const merged = [...skipped].reverse().find((t) => t.m.attachment)?.m.attachment;
		const attached = m.attachment ?? merged;
		const doc = attached?.kind === 'document' ? docText(attached.text) : '';
		const replied = replyNote(m);
		if (last?.role === 'user' && (hint || doc || replied || m.media?.kind === 'image')) {
			const text = [replied, String(last.content), doc, hint].filter(Boolean).join('\n\n');
			if (m.media?.kind === 'image') {
				const image = await m.media.download();
				const path = await saveFile(m.threadId, m.messageId, m.media.mimetype, image);
				m.attachment = { kind: 'photo', path, mimetype: m.media.mimetype };
				messages[messages.length - 1] = {
					role: 'user',
					content: [
						{ type: 'text', text },
						{ type: 'file', data: image, mediaType: m.media.mimetype }
					]
				};
			} else {
				messages[messages.length - 1] = { role: 'user', content: text };
			}
		}
		// Who's asking, from the channel, for tools that must know (save/saved:
		// a DM save is private to its sender). Never taken from the model.
		const asker: Asker = {
			sender: m.person?.name ?? null,
			isDM: m.isDM,
			channel: m.channel,
			threadId: m.threadId,
			messageId: m.messageId,
			attachment: m.attachment ?? attached,
			// A quiet (untagged) turn only acts on lists; it never saves on its own.
			quiet: !!m.triage
		};
		const result = await runAgentStream(
			{
				messages,
				options: { asker, sessionId },
				onStepEnd: (step) => void steps.push(step),
				onToolExecutionEnd: ({ toolCall, toolOutput }) => {
					if (
						toolOutput.type === 'tool-result' &&
						changedSomething(toolCall.toolName, toolOutput.output)
					)
						wrote.push(toolCall.toolName);
				}
			},
			(r) => channel.reply(m, r)
		);
		const reply = await finalText(result);
		// A quiet turn's reply was never shown: keep it as a note, so later
		// turns don't think they said it to anyone.
		const text = reply && m.triage ? `${QUIET_PREFIX}${reply}` : reply;
		keepRun(sessionId, turnId, steps, m.channel, text);
		// Nothing came back (the model stopped without text): say so rather than go silent.
		if (!reply && !m.triage)
			await channel.send(m.threadId, { markdown: EMPTY_REPLY }).catch(() => {});
		if (reply && !m.triage && !m.isDM) remember(m, botLine(reply));
		ev.done();
	} catch (err) {
		const failure = describeChatError(err);
		logErr(SCOPE, `agent turn failed (${m.threadId}, ${failure.kind})`, err);
		ev.fail(err, { kind: failure.kind });
		try {
			if (sessionId) keepRun(sessionId, turnId, steps, m.channel, '', failure.kind);
		} catch (e) {
			logErr(SCOPE, `couldn't keep the failed run (${m.threadId})`, e);
		}
		// A quiet (triaged) turn fails silently — nobody asked.
		if (!m.triage) {
			// Say what had already been done, so "ask again" doesn't do it twice.
			await channel.send(m.threadId, { markdown: failureMessage(failure, wrote) }).catch(() => {});
		}
	} finally {
		stopTyping();
	}
}

/** Start every configured channel. Calling it again (a dev reload re-runs the
 *  init hook) stops the running channels first — two WhatsApp sockets on one
 *  login knock each other off, two Telegram pollers get 409s. */
export async function bootChannels(): Promise<void> {
	if (channels.length) {
		await Promise.allSettled(channels.map((c) => c.stop()));
		channels.length = 0;
	}
	for (const channel of [telegramChannel(), whatsappChannel()]) {
		if (!channel) continue;
		channels.push(channel);
		await channel.start(
			(m) => accept(channel, m),
			(r) =>
				onCardReaction({ sender: r.person.name, messageId: r.messageId, emoji: r.emoji }).then(
					() => {}
				)
		);
	}
}

/** Send a message the bot starts itself (a reminder, an approval card) to a
 *  chat on a named channel. Returns the message id where the platform gives one. */
export async function sendTo(
	name: ChannelName,
	threadId: string,
	out: Outgoing
): Promise<string | undefined> {
	const channel = channels.find((c) => c.name === name);
	if (!channel) throw new Error(`${name} is not connected`);
	return channel.send(threadId, out);
}

// Approval cards for calendar requests go out through the same channels.
setDeliver((name, threadId, markdown) => sendTo(name, threadId, { markdown }));

/** Stop polling/sockets, then let running turns finish (deploy SIGTERM). */
export async function stopChannels(): Promise<void> {
	await Promise.allSettled(channels.map((c) => c.stop()));
	await queue.drain();
	channels.length = 0;
}

/** Each running channel and whether it is connected (`/admin`). */
export function channelStatuses(): { name: ChannelName; status: ChannelStatus }[] {
	return channels.map((c) => ({ name: c.name, status: c.status() }));
}
