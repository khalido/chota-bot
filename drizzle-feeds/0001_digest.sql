-- Rebuilt rather than ALTER ... ADD: added columns go last, and the large ones
-- (judgement, body) must stay last so filters never read past a year of text.
CREATE TABLE `__new_feed_entry` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`feed_id` integer NOT NULL,
	`guid` text NOT NULL,
	`link` text,
	`canonical_url` text,
	`title` text NOT NULL,
	`author` text,
	`published_at` integer,
	`seen_at` integer NOT NULL,
	`summary` text DEFAULT '' NOT NULL,
	`body_truncated` integer DEFAULT false NOT NULL,
	`image_url` text,
	`discussion_url` text,
	`tags` text,
	`pick_p` real,
	`pick_model` text,
	`pick_hash` text,
	`judged_at` integer,
	`judge_attempts` integer DEFAULT 0 NOT NULL,
	`expired_at` integer,
	`digest` text,
	`digest_by` text,
	`digest_tries` integer DEFAULT 0 NOT NULL,
	`judgement` text,
	`body` text,
	FOREIGN KEY (`feed_id`) REFERENCES `feed`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
INSERT INTO `__new_feed_entry` (`id`, `feed_id`, `guid`, `link`, `canonical_url`, `title`, `author`, `published_at`, `seen_at`, `summary`, `body_truncated`, `image_url`, `discussion_url`, `tags`, `pick_p`, `pick_model`, `pick_hash`, `judged_at`, `judge_attempts`, `expired_at`, `judgement`, `body`) SELECT `id`, `feed_id`, `guid`, `link`, `canonical_url`, `title`, `author`, `published_at`, `seen_at`, `summary`, `body_truncated`, `image_url`, `discussion_url`, `tags`, `pick_p`, `pick_model`, `pick_hash`, `judged_at`, `judge_attempts`, `expired_at`, `judgement`, `body` FROM `feed_entry`;--> statement-breakpoint
DROP TABLE `feed_entry`;--> statement-breakpoint
ALTER TABLE `__new_feed_entry` RENAME TO `feed_entry`;--> statement-breakpoint
CREATE UNIQUE INDEX `feed_entry_feed_guid` ON `feed_entry` (`feed_id`,`guid`);--> statement-breakpoint
CREATE INDEX `feed_entry_judge_queue` ON `feed_entry` (`judged_at`,`seen_at`);--> statement-breakpoint
CREATE INDEX `feed_entry_by_feed_date` ON `feed_entry` (`feed_id`,`published_at`);--> statement-breakpoint
CREATE INDEX `feed_entry_canonical` ON `feed_entry` (`canonical_url`);
