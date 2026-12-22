CREATE TABLE `game_players` (
	`id` text PRIMARY KEY NOT NULL,
	`game_id` text NOT NULL,
	`player_id` text NOT NULL,
	`seat_index` integer NOT NULL,
	`avatar_id` text NOT NULL,
	`score` integer DEFAULT 0 NOT NULL,
	`rank` integer,
	`correct_answers` integer DEFAULT 0 NOT NULL,
	`total_answers` integer DEFAULT 0 NOT NULL,
	`avg_response_time_ms` integer DEFAULT 0 NOT NULL,
	`attacks_sent` integer DEFAULT 0 NOT NULL,
	`attacks_received` integer DEFAULT 0 NOT NULL,
	`joined_at` text NOT NULL,
	FOREIGN KEY (`game_id`) REFERENCES `games`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `game_players_game_player_idx` ON `game_players` (`game_id`,`player_id`);--> statement-breakpoint
CREATE TABLE `games` (
	`id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`status` text NOT NULL,
	`config_json` text DEFAULT '{}' NOT NULL,
	`winner_player_id` text,
	`started_at` text,
	`ended_at` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`winner_player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `played_questions` (
	`id` text PRIMARY KEY NOT NULL,
	`question_id` text NOT NULL,
	`game_id` text,
	`played_at` text NOT NULL,
	FOREIGN KEY (`question_id`) REFERENCES `questions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`game_id`) REFERENCES `games`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `played_questions_question_id_idx` ON `played_questions` (`question_id`);--> statement-breakpoint
CREATE INDEX `played_questions_played_at_idx` ON `played_questions` (`played_at`);--> statement-breakpoint
CREATE TABLE `players` (
	`id` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`name_normalized` text NOT NULL,
	`avatar_id` text NOT NULL,
	`games_played` integer DEFAULT 0 NOT NULL,
	`wins` integer DEFAULT 0 NOT NULL,
	`correct_answers` integer DEFAULT 0 NOT NULL,
	`total_answers` integer DEFAULT 0 NOT NULL,
	`total_response_time_ms` integer DEFAULT 0 NOT NULL,
	`attacks_sent` integer DEFAULT 0 NOT NULL,
	`attacks_received` integer DEFAULT 0 NOT NULL,
	`category_stats_json` text DEFAULT '{}' NOT NULL,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `players_name_normalized_idx` ON `players` (`name_normalized`);--> statement-breakpoint
CREATE TABLE `questions` (
	`id` text PRIMARY KEY NOT NULL,
	`category` text NOT NULL,
	`difficulty` text NOT NULL,
	`text_screen` text NOT NULL,
	`text_tts` text NOT NULL,
	`choices_json` text NOT NULL,
	`correct_index` integer NOT NULL,
	`tts_filename` text,
	`tags_json` text DEFAULT '[]' NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `questions_category_idx` ON `questions` (`category`);--> statement-breakpoint
CREATE INDEX `questions_difficulty_idx` ON `questions` (`difficulty`);--> statement-breakpoint
CREATE INDEX `questions_category_difficulty_idx` ON `questions` (`category`,`difficulty`);--> statement-breakpoint
CREATE TABLE `round_events` (
	`id` text PRIMARY KEY NOT NULL,
	`game_id` text NOT NULL,
	`round_index` integer NOT NULL,
	`round_type` text NOT NULL,
	`question_id` text,
	`actor_player_id` text,
	`target_player_id` text,
	`event_type` text NOT NULL,
	`points_delta` integer DEFAULT 0 NOT NULL,
	`response_time_ms` integer,
	`payload_json` text DEFAULT '{}' NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`game_id`) REFERENCES `games`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`question_id`) REFERENCES `questions`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`actor_player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`target_player_id`) REFERENCES `players`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX `round_events_game_id_idx` ON `round_events` (`game_id`);--> statement-breakpoint
CREATE INDEX `round_events_game_round_idx` ON `round_events` (`game_id`,`round_index`);