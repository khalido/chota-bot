CREATE TABLE `feed` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`url` text NOT NULL,
	`title` text,
	`topic` text NOT NULL,
	`audience` text DEFAULT 'family' NOT NULL,
	`no_rewrite` integer DEFAULT false NOT NULL,
	`final_url` text,
	`etag` text,
	`last_modified` text,
	`fetched_at` integer,
	`last_ok_at` integer,
	`last_error` text,
	`consecutive_failures` integer DEFAULT 0 NOT NULL,
	`next_fetch_at` integer,
	`gone` integer DEFAULT false NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `feed_url_unique` ON `feed` (`url`);--> statement-breakpoint
CREATE TABLE `feed_entry` (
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
	`judgement` text,
	`body` text,
	FOREIGN KEY (`feed_id`) REFERENCES `feed`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `feed_entry_feed_guid` ON `feed_entry` (`feed_id`,`guid`);--> statement-breakpoint
CREATE INDEX `feed_entry_judge_queue` ON `feed_entry` (`judged_at`,`seen_at`);--> statement-breakpoint
CREATE INDEX `feed_entry_by_feed_date` ON `feed_entry` (`feed_id`,`published_at`);--> statement-breakpoint
CREATE INDEX `feed_entry_canonical` ON `feed_entry` (`canonical_url`);