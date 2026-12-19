/**
 * The channel contract — what the shared router (`./index.ts`) sees of
 * Telegram, WhatsApp, and whatever comes next. Adapters own transport,
 * identity and formatting; the router owns allowlist, group gate, queue,
 * history and the agent run. Shape borrowed from Vercel's Chat SDK (see
 * docs/agent.md §Channels) without the SDK.
 */
import type { FamilyMember } from '#lib/config.ts';
import type { ChotaStreamResult } from '#lib/server/agent/index.ts';
import type { Attachment } from '#lib/server/tools/content.ts';

export type ChannelName = 'telegram' | 'whatsapp';

export interface Incoming {
	/** `tg:<chatId>` / `wa:<jid>`: where to reply. `sessionKeyFor` turns it into the history and queue key. */
	threadId: string;
	channel: ChannelName;
	/** Platform message id, for replies, reactions and dedupe. */
	messageId: string;
	/** The family member who sent it, if the adapter could tell. */
	person: FamilyMember | null;
	/** Display name as the platform gives it (used when `person` is null). */
	senderName: string;
	/** Text or caption, with mentions of the bot rewritten to `@chota`. */
	text: string;
	isDM: boolean;
	/** The message this one replies to (its text, trimmed), when it's a reply: so "tag this" knows what "this" is. */
	replyTo?: { text: string; fromBot: boolean };
	/** @chota, or a reply to one of the bot's messages. */
	isMention: boolean;
	/** Delivered late, after a reconnect (WhatsApp `append`). */
	catchUp: boolean;
	sentAt: Date;
	/** A photo, voice note or document. Downloaded only once the message
	 *  passes the gates — never on arrival. */
	media?: {
		kind: 'image' | 'audio' | 'document';
		mimetype: string;
		fileName?: string;
		/** Bytes, when the platform says. */
		size?: number;
		download: () => Promise<Buffer>;
	};
	/** The file kept from this message (set by the router once saved), for
	 *  the save tool. */
	attachment?: Attachment;
	/** Set by the router for a triaged (untagged) message: a note for the
	 *  agent, and answer with a reaction only, no message. */
	triage?: { hint: string };
}

export type Outgoing =
	| { markdown: string }
	| { image: Buffer; caption?: string }
	| { document: Buffer; fileName: string; mimetype?: string };

export interface Channel {
	readonly name: ChannelName;
	/** Connect and deliver allowlisted messages to `onMessage`. Resolves once
	 *  started; doesn't wait for the connection to stay up. */
	start(
		onMessage: (m: Incoming) => Promise<void>,
		onReaction?: (r: Reaction) => Promise<void>
	): Promise<void>;
	/** Disconnect, finishing any in-flight send. */
	stop(): Promise<void>;
	/** Returns the sent message's id where the platform gives one. */
	send(threadId: string, out: Outgoing): Promise<string | undefined>;
	/** Show the agent's reply as it streams — however this channel can
	 *  (Telegram drafts with a thinking status; WhatsApp typing, then one
	 *  message). The router reads the final text from `result` for history. */
	reply(m: Incoming, result: ChotaStreamResult): Promise<void>;
	/** "Working on it" signal while the agent runs; returns a stop function. */
	typing(m: Incoming): () => void;
	react?(m: Incoming, emoji: string): Promise<void>;
	/** Is it connected, in a few words (`/admin`). */
	status(): ChannelStatus;
}

/** How a status dot reads on /admin. */
export type Tone = 'ok' | 'warn' | 'bad' | 'off';

export interface ChannelStatus {
	/** ok connected, warn on the way (starting, reconnecting), bad needs a person. */
	tone: Exclude<Tone, 'off'>;
	/** "connected", "reconnecting", "logged out; re-link it on the bot phone". */
	text: string;
	/** Since when it has been in this state. */
	since?: Date;
}

/** Someone reacted to one of the bot's messages (WhatsApp). */
export interface Reaction {
	channel: ChannelName;
	/** The family member who reacted. */
	person: FamilyMember;
	/** The bot message reacted to. */
	messageId: string;
	/** Empty when a reaction was taken back. */
	emoji: string;
}
