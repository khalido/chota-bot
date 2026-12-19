/**
 * Telegram channel — grammY long polling, streamed Rich Message replies, and
 * the Telegram-only bits (/start, /print and its buttons). The conversation
 * itself (queue, history, agent) is the router's: `./index.ts`.
 *
 * Long polling (not webhooks): `bot.start()` runs an outbound `getUpdates`
 * loop inside this same Node process — NAT-friendly, no public URL, no second
 * service. See docs/telegram.md.
 *
 * Boot gate: starts whenever TELEGRAM_BOT_TOKEN is set. The hard rule is ONE
 * POLLER PER TOKEN — two processes calling getUpdates on the same token (your
 * Mac + the box) cause 409 conflicts. Locally use a throwaway dev token.
 *
 * Allowlist: only chats in `chota.config.ts > telegram.allowedChatIds` reach
 * the router. The exact `/start` command is answered for anyone (so they can
 * fetch their chat ID to be added) and never reaches the router. In groups, Telegram's privacy mode already limits the bot to
 * commands, @mentions and replies to it, so everything delivered counts as
 * addressed.
 */
import { Bot, InputFile, InlineKeyboard, GrammyError, HttpError, type Context } from 'grammy';
import type { Chat, Message } from 'grammy/types';
import { autoRetry } from '@grammyjs/auto-retry';
import { TELEGRAM_BOT_TOKEN } from '$app/env/private';
import { getConfig, getFamily } from '#lib/server/config.ts';
import { composeImage } from '#lib/server/print/composers.ts';
import { getRecipients, FAMILY_RECIPIENT } from '#lib/server/print/sections.ts';
import { streamRichReply } from '#lib/server/telegram/stream.ts';
import { errorMessage, log, logErr } from '#lib/server/log.ts';
import { registerAlertChannel } from '#lib/server/alerts.ts';
import { recordSent, sessionKeyFor } from '#lib/server/agent/history.ts';
import { cleanLinks } from '#lib/server/links.ts';
import type { Channel, ChannelStatus, Incoming, Outgoing } from './types';

const SCOPE = 'telegram';

const isAllowed = (chatId: number | undefined) =>
	chatId !== undefined && (getConfig().telegram?.allowedChatIds ?? []).includes(chatId);

/** `tg:-100123` → -100123 */
const chatIdOf = (threadId: string) => Number(threadId.slice('tg:'.length));

/** The same family member as on WhatsApp, if their Telegram id is on file. */
const personByTelegram = (id: number) => getFamily().find((p) => p.telegram === id) ?? null;

/** Title-case a recipient slug for display: `kid1` → `Kid1`, `family` → `Family`. */
const titleCase = (who: string) => who.charAt(0).toUpperCase() + who.slice(1);

/** Valid print recipients: each configured person + the whole-family sheet. */
const printRecipients = () => [...getRecipients(), FAMILY_RECIPIENT];

/** Render a recipient's brief PNG (same image the printer uses) and send it. */
async function sendBrief(ctx: Context, who: string) {
	await ctx.replyWithChatAction('upload_photo');
	const composed = await composeImage(who);
	if (!composed) {
		await ctx.reply(`I don't have a brief for "${who}".`);
		return;
	}
	await ctx.replyWithPhoto(new InputFile(composed.image, `${who}.png`), {
		caption: `${titleCase(who)}'s brief`
	});
}

/** The grammY context behind each Incoming, for replying in place. */
const contexts = new WeakMap<Incoming, Context>();

/** The Telegram channel, or null when no token is set (dev machines). */
export function telegramChannel(): Channel | null {
	const token = TELEGRAM_BOT_TOKEN;
	if (!token) {
		log(SCOPE, 'no TELEGRAM_BOT_TOKEN — Telegram disabled');
		return null;
	}
	const bot = new Bot(token);
	// Retry any outgoing call Telegram rate-limits (429), honouring retry_after.
	// grammY's built-in retries only cover getMe/deleteWebhook.
	bot.api.config.use(autoRetry());

	const send = async (threadId: string, out: Outgoing) => {
		const chatId = chatIdOf(threadId);
		let sent: { message_id: number };
		if ('markdown' in out) {
			sent = await bot.api
				.sendRichMessage(chatId, { markdown: cleanLinks(out.markdown) })
				.catch(() => bot.api.sendMessage(chatId, cleanLinks(out.markdown)));
		} else if ('image' in out) {
			sent = await bot.api.sendPhoto(chatId, new InputFile(out.image), { caption: out.caption });
		} else {
			sent = await bot.api.sendDocument(chatId, new InputFile(out.document, out.fileName));
		}
		return String(sent.message_id);
	};

	let polling: ChannelStatus = { tone: 'warn', text: 'starting', since: new Date() };

	return {
		name: 'telegram',
		send,
		status: () => polling,

		async start(onMessage) {
			// Alerts (failed jobs, printer problems) go to the notify chats.
			registerAlertChannel('telegram', async (text, { silent }) => {
				const ids = getConfig().telegram?.notifyChatIds ?? [];
				if (!ids.length) throw new Error('no telegram.notifyChatIds configured');
				// Each chat on its own; only all failing counts as unsent (a resend
				// would otherwise repeat it to the chats that got it).
				const results = await Promise.allSettled(
					ids.map((id) => bot.api.sendMessage(id, text, { disable_notification: silent }))
				);
				results.forEach((r, i) => {
					if (r.status !== 'fulfilled') return;
					const person = personByTelegram(ids[i]);
					// A positive Telegram chat id is a private chat.
					const key = sessionKeyFor({ threadId: `tg:${ids[i]}`, isDM: ids[i] > 0, person });
					recordSent(key, text, 'telegram');
				});
				const failed = results.filter((r) => r.status === 'rejected');
				if (failed.length === ids.length) throw (failed[0] as PromiseRejectedResult).reason;
				if (failed.length) logErr(SCOPE, 'alert not delivered to every notify chat', failed[0]);
			});

			// /start is the one thing open to everyone (onboarding: it shows the ids
			// to add to the config), so it sits above the gate.
			bot.command('start', async (ctx) => {
				const id = ctx.chat.id;
				// The user id goes on their family entry (`family[].telegram`).
				const you = ctx.from ? `\nYour Telegram user ID is ${ctx.from.id}.` : '';
				await ctx.reply(
					isAllowed(id)
						? `Hey, I'm Chota. Ask me anything, or /print a brief.${you}`
						: `Hey, I'm Chota. You're not on the family list yet.\nYour chat ID is ${id} — add it to chota.config.ts > telegram.allowedChatIds.${you}`
				);
			});

			// Allowlist gate. Everything registered below it needs an allowed chat;
			// anyone else is dropped, with a chat-ID hint on a plain message. Only the
			// /start command above is open, and grammY matches that exactly: a prefix
			// check here once let "/starter …" from any chat through to the agent.
			bot.use(async (ctx, next) => {
				if (isAllowed(ctx.chat?.id)) return next();
				log(SCOPE, `dropped update from un-whitelisted chat ${ctx.chat?.id}`);
				if (ctx.message) {
					await ctx.reply(
						`Not authorised yet. Your chat ID is ${ctx.chat?.id} — ask a parent to add it to the family list.`
					);
				}
			});

			// /print [who] — send a brief image. No/invalid arg → recipient buttons.
			bot.command('print', async (ctx) => {
				const arg = ctx.match.trim().toLowerCase();
				const recipients = printRecipients();
				if (arg && recipients.includes(arg)) return sendBrief(ctx, arg);
				const kb = new InlineKeyboard();
				for (const who of recipients) kb.text(titleCase(who), `print:${who}`);
				await ctx.reply('Whose brief?', { reply_markup: kb });
			});

			bot.callbackQuery(/^print:(.+)$/, async (ctx) => {
				const who = ctx.match[1];
				await ctx.answerCallbackQuery();
				if (printRecipients().includes(who)) await sendBrief(ctx, who);
			});

			const incoming = (ctx: Context & { chat: Chat; message: Message }, text: string) => {
				const m: Incoming = {
					threadId: `tg:${ctx.chat.id}`,
					channel: 'telegram',
					messageId: String(ctx.message.message_id),
					person: ctx.from ? personByTelegram(ctx.from.id) : null,
					senderName: ctx.from?.first_name ?? 'Someone',
					text,
					isDM: ctx.chat.type === 'private',
					...(ctx.message.reply_to_message
						? {
								replyTo: {
									text: (
										ctx.message.reply_to_message.text ??
										ctx.message.reply_to_message.caption ??
										''
									).slice(0, 400),
									fromBot: !!ctx.message.reply_to_message.from?.is_bot
								}
							}
						: {}),
					isMention: true, // privacy mode: groups only deliver what's addressed to us
					catchUp: false, // drop_pending_updates: nothing old arrives
					sentAt: new Date(ctx.message.date * 1000)
				};
				contexts.set(m, ctx);
				return m;
			};
			// A file is fetched only when the router asks (after its gates).
			const download = (fileId: string) => async () => {
				const file = await bot.api.getFile(fileId);
				const res = await fetch(`https://api.telegram.org/file/bot${token}/${file.file_path}`);
				if (!res.ok) throw new Error(`telegram file download ${res.status}`);
				return Buffer.from(await res.arrayBuffer());
			};

			bot.on('message:text', (ctx) => onMessage(incoming(ctx, ctx.message.text)));
			bot.on('message:photo', (ctx) => {
				const m = incoming(ctx, ctx.message.caption ?? '');
				const biggest = ctx.message.photo.at(-1)!;
				m.media = { kind: 'image', mimetype: 'image/jpeg', download: download(biggest.file_id) };
				return onMessage(m);
			});
			bot.on(['message:voice', 'message:audio'], (ctx) => {
				const v = ctx.message.voice ?? ctx.message.audio!;
				const m = incoming(ctx, ctx.message.caption ?? '');
				m.media = {
					kind: 'audio',
					mimetype: v.mime_type ?? 'audio/ogg',
					download: download(v.file_id)
				};
				return onMessage(m);
			});
			bot.on('message:document', (ctx) => {
				const d = ctx.message.document;
				const m = incoming(ctx, ctx.message.caption ?? '');
				m.media = {
					kind: 'document',
					mimetype: d.mime_type ?? 'application/octet-stream',
					fileName: d.file_name,
					size: d.file_size, // the router refuses over 20 MB (also Telegram's bot limit)
					download: download(d.file_id)
				};
				return onMessage(m);
			});

			// grammY surfaces network / API errors here rather than throwing into
			// the polling loop — log them so a flaky run is visible, never fatal.
			bot.catch((err) => {
				const e = err.error;
				if (e instanceof GrammyError) logErr(SCOPE, 'telegram API error', e.description);
				else if (e instanceof HttpError) logErr(SCOPE, 'network error talking to telegram', e);
				else logErr(SCOPE, 'unexpected bot error', e);
			});

			// Fire-and-forget: bot.start() resolves only when polling stops. Its
			// rejection (401 bad token, 409 another poller) is caught so it can't
			// crash the process.
			bot
				.start({
					drop_pending_updates: true, // don't answer messages queued while we were down
					// Only the update types we handle; getUpdates remembers this
					// server-side. Reactions-as-input would add 'message_reaction'.
					allowed_updates: ['message', 'callback_query'],
					onStart: async (info) => {
						polling = { tone: 'ok', text: 'polling', since: new Date() };
						log(SCOPE, `polling as @${info.username}`);
						await bot.api
							.setMyCommands([
								{ command: 'start', description: 'Say hi / get your chat ID' },
								// Example recipient comes from config — real names never live in code.
								{
									command: 'print',
									description: `Print a brief (e.g. /print ${getRecipients()[0] ?? 'family'})`
								}
							])
							.catch((err) => logErr(SCOPE, 'setMyCommands failed', err));
					}
				})
				.catch((err) => {
					polling = { tone: 'bad', text: `stopped: ${errorMessage(err)}`, since: new Date() };
					logErr(SCOPE, 'bot.start() failed — polling not running', err);
				});
		},

		async stop() {
			await bot.stop();
		},

		async reply(m, result) {
			const ctx = contexts.get(m);
			if (!ctx) throw new Error('telegram reply without its context');
			// A Bot API 10.1 Rich Message: a <tg-thinking> block while tools run,
			// then the answer streaming in; plain-reply fallback.
			await streamRichReply(ctx, result);
		},

		typing(m) {
			// "typing…" expires after 5s; the agent can take longer, so renew it
			// until the run finishes (the thinking draft takes over once a tool
			// fires or text streams).
			const chatId = chatIdOf(m.threadId);
			const ping = () => bot.api.sendChatAction(chatId, 'typing').catch(() => {});
			ping();
			const timer = setInterval(ping, 4500);
			return () => clearInterval(timer);
		}
	};
}
