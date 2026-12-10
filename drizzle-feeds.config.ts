// data/feeds.db's migrations (src/lib/server/feeds/schema.ts). Generate only:
// `bunx drizzle-kit generate --config drizzle-feeds.config.ts --name <what>`.
// They run when the app opens the file (src/lib/server/feeds/db.ts), not in deploy.sh.
import { defineConfig } from 'drizzle-kit';

export default defineConfig({
	schema: './src/lib/server/feeds/schema.ts',
	dialect: 'sqlite',
	out: './drizzle-feeds',
	strict: true
});
