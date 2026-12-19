/** The `content` table as SQL, for tests that build it in memory. Keep in step with content.schema.ts. */
export const CONTENT_TABLE = `CREATE TABLE content (
	id integer PRIMARY KEY AUTOINCREMENT NOT NULL, sender text NOT NULL, scope text NOT NULL,
	kind text NOT NULL, channel text NOT NULL, thread_id text NOT NULL, message_id text NOT NULL,
	url text, file text, file_name text, mimetype text, title text NOT NULL, summary text NOT NULL,
	text text NOT NULL, tags text NOT NULL, note text, author text, site_name text,
	published_at text, source_kind text, quote text, suggested_tags text DEFAULT '' NOT NULL,
	model text, created_at integer NOT NULL, updated_at integer)`;
