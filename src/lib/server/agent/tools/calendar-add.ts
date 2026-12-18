/**
 * calendar_add agent-tool — put events on the family calendar, with a parent's
 * yes first. Wraps `#lib/server/calendar-requests.ts`, which holds every rule:
 * this tool never writes to the calendar itself. `request` sends an approval
 * card; only a parent's 👍 on it adds the events, so nothing the model reads
 * can approve. `decline` is a parent saying no in words.
 */
import { tool } from 'ai';
import { z } from 'zod';
import {
	DAYS,
	declineRequest,
	MAX_EVENTS,
	pendingRequests,
	RequestRefused,
	requestEvents
} from '#lib/server/calendar-requests.ts';
import { NeedsSignIn } from '#lib/server/tools/calendar.ts';
import { AskerSchema } from '#lib/server/tools/content.ts';
import { errorMessage } from '#lib/server/log.ts';
import type { ChannelName } from '#lib/server/channels/types.ts';
import { ymd } from './schemas';

const hhmm = z.string().regex(/^\d{2}:\d{2}$/, 'must be HH:MM');

const EventSchema = z.object({
	title: z.string().describe('Short, as it should appear: "Kid1 volleyball training".'),
	date: ymd.describe('Sydney date. For a repeat, the first date.'),
	start: hhmm.describe('Start, 24-hour Sydney time. Leave out for all day.').optional(),
	end: hhmm.describe('End. Leave out if unknown (an hour is assumed).').optional(),
	location: z.string().optional(),
	notes: z.string().describe('Anything else worth keeping: what to bring, who drives.').optional(),
	repeat: z
		.object({
			days: z.array(z.enum(DAYS)).min(1),
			until: ymd.describe('Last date it can fall on.')
		})
		.describe('Weekly, e.g. training every Mon and Thu until the end of term.')
		.optional()
});

export const calendarAddTool = tool({
	description:
		'Add events to the family Google Calendar. Never adds anything itself: action=request checks the calendar for clashes and repeats, then sends an approval card to WhatsApp, and a parent adds the events with 👍 on that card. ' +
		"A parent asking on WhatsApp gets the card in the same chat; anyone else's request goes to the parents, and you tell them you've asked. " +
		'Use it when someone asks to add events, or sends a schedule, flyer or PDF and asks you to add or sort it. Read every date and time from what they sent; never guess one. Put a weekly pattern in one event with `repeat`, not one event per week. ' +
		"After request, don't repeat the card: say in a line what it found (clashes, already there) and that a 👍 on the card adds them. " +
		'A typed "yes" adds nothing; tell them to 👍 the card. action=decline when a parent says no in words: pass the request id from action=pending.',
	inputSchema: z.object({
		action: z.enum(['request', 'pending', 'decline']),
		events: z.array(EventSchema).min(1).max(MAX_EVENTS).describe('For request.').optional(),
		id: z.number().int().describe('For decline: the request id from pending.').optional()
	}),
	contextSchema: z.object({ asker: AskerSchema.optional() }),
	execute: async (input, { context }) => {
		const { asker } = context;
		if (!asker) return { error: 'adding to the calendar only works from a family chat' };
		// A quiet turn (an untagged group message) never sends cards.
		if (asker.quiet) return { error: 'not in a quiet turn' };
		try {
			switch (input.action) {
				case 'request': {
					if (!input.events?.length) return { error: 'request needs events' };
					return {
						requested: await requestEvents(input.events, {
							sender: asker.sender,
							channel: asker.channel as ChannelName,
							threadId: asker.threadId,
							messageId: asker.messageId
						})
					};
				}
				case 'pending':
					return { pending: await pendingRequests() };
				case 'decline': {
					if (input.id === undefined) return { error: 'decline needs the id from pending' };
					return {
						decided: await declineRequest(
							{ sender: asker.sender, threadId: asker.threadId },
							input.id
						)
					};
				}
			}
		} catch (err) {
			if (err instanceof RequestRefused || err instanceof NeedsSignIn)
				return { error: err.message };
			return { error: `calendar unavailable: ${errorMessage(err)}` };
		}
	}
});
