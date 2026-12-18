import { sqliteTable, text, integer } from 'drizzle-orm/sqlite-core';

/**
 * A request to add events to the family calendar, made in chat. A parent
 * approves it with 👍 on the card chota sends (on WhatsApp); a kid's request
 * goes to the parents. `deciding` is held while one parent's answer is applied. `calendar-requests.ts` owns the rules.
 */
export const calendarRequest = sqliteTable('calendar_request', {
	id: integer('id').primaryKey({ autoIncrement: true }),
	status: text('status', { enum: ['pending', 'deciding', 'added', 'declined'] })
		.notNull()
		.default('pending'),
	/** The family member who asked. */
	requester: text('requester').notNull(),
	/** Where they asked, so they hear the answer there. */
	channel: text('channel', { enum: ['telegram', 'whatsapp'] }).notNull(),
	threadId: text('thread_id').notNull(),
	/** The message that asked. */
	messageId: text('message_id').notNull(),
	/** The events, as JSON (`NewEvent[]`). */
	events: text('events').notNull(),
	/** The cards sent for approval, as JSON (`Card[]`): a 👍 on one of these decides. */
	cards: text('cards').notNull().default('[]'),
	decidedBy: text('decided_by'),
	decidedAt: integer('decided_at', { mode: 'timestamp_ms' }),
	/** What adding did, as JSON: ids added and ids already there. */
	result: text('result'),
	createdAt: integer('created_at', { mode: 'timestamp_ms' })
		.notNull()
		.$defaultFn(() => new Date())
});
