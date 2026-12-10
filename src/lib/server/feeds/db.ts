/**
 * `data/feeds.db`, opened on first use and migrated from `drizzle-feeds/`
 * (both found from the working directory, the repo root on the box and in
 * tests). Tests open their own with `openFeedsDb(':memory:')`.
 */
import { mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import Database from 'better-sqlite3';
import { drizzle, type BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import * as schema from './schema.ts';

export type FeedsDb = BetterSQLite3Database<typeof schema>;

/** Open (creating if needed) and migrate a feeds database. */
export function openFeedsDb(file: string): FeedsDb {
	if (file !== ':memory:') mkdirSync(dirname(file), { recursive: true });
	const client = new Database(file);
	// Reads (the news tool) carry on while a fetch writes.
	client.pragma('journal_mode = WAL');
	const db = drizzle(client, { schema });
	migrate(db, { migrationsFolder: join(process.cwd(), 'drizzle-feeds') });
	return db;
}

let shared: FeedsDb | undefined;

/** The app's feeds database, `data/feeds.db`. */
export function feedsDb(): FeedsDb {
	shared ??= openFeedsDb(join(process.cwd(), 'data', 'feeds.db'));
	return shared;
}
