CREATE TABLE IF NOT EXISTS `playtest_sessions` (
	`game_id` text PRIMARY KEY NOT NULL,
	`code` text NOT NULL,
	`status` text NOT NULL,
	`export_format_version` text NOT NULL,
	`app_version` text,
	`git_commit` text,
	`preset_id` text,
	`solo_test_mode` integer DEFAULT 0 NOT NULL,
	`config_json` text DEFAULT '{}' NOT NULL,
	`players_json` text DEFAULT '[]' NOT NULL,
	`player_count` integer DEFAULT 0 NOT NULL,
	`winner_player_id` text,
	`winner_name` text,
	`awards_json` text DEFAULT '[]' NOT NULL,
	`tv_quality` text,
	`tv_stage3d_enabled` integer,
	`questions_played` integer DEFAULT 0 NOT NULL,
	`pause_count` integer DEFAULT 0 NOT NULL,
	`total_pause_ms` integer DEFAULT 0 NOT NULL,
	`duration_ms` integer DEFAULT 0 NOT NULL,
	`started_at` text NOT NULL,
	`ended_at` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `playtest_sessions_started_at_idx` ON `playtest_sessions` (`started_at`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `playtest_sessions_status_idx` ON `playtest_sessions` (`status`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `playtest_timeline_events` (
	`id` text PRIMARY KEY NOT NULL,
	`game_id` text NOT NULL,
	`event_key` text NOT NULL,
	`event_type` text NOT NULL,
	`relative_ms` integer NOT NULL,
	`occurred_at` text NOT NULL,
	`round_index` integer,
	`round_type` text,
	`question_id` text,
	`actor_player_id` text,
	`actor_name` text,
	`target_player_id` text,
	`target_name` text,
	`points_delta` integer DEFAULT 0 NOT NULL,
	`payload_json` text DEFAULT '{}' NOT NULL,
	FOREIGN KEY (`game_id`) REFERENCES `playtest_sessions`(`game_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `playtest_timeline_game_event_key_idx` ON `playtest_timeline_events` (`game_id`, `event_key`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `playtest_timeline_game_rel_idx` ON `playtest_timeline_events` (`game_id`, `relative_ms`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `playtest_audio_occurrences` (
	`id` text PRIMARY KEY NOT NULL,
	`game_id` text NOT NULL,
	`occurrence_key` text NOT NULL,
	`kind` text NOT NULL,
	`line_id` text NOT NULL,
	`category` text NOT NULL,
	`text_exact` text NOT NULL,
	`audio_ref` text,
	`target_player_id` text,
	`target_player_name` text,
	`player_first_name` text,
	`context` text,
	`round_index` integer,
	`round_type` text,
	`question_id` text,
	`mood` text,
	`theoretical_duration_ms` integer DEFAULT 0 NOT NULL,
	`actual_duration_ms` integer,
	`requested_at` text NOT NULL,
	`received_at` text,
	`started_at` text,
	`ended_at` text,
	`status` text NOT NULL,
	`overlap_detected` integer DEFAULT 0 NOT NULL,
	`error_message` text,
	`clips_json` text DEFAULT '[]' NOT NULL,
	`evening_date` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`game_id`) REFERENCES `playtest_sessions`(`game_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `playtest_audio_game_occ_key_idx` ON `playtest_audio_occurrences` (`game_id`, `occurrence_key`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `playtest_audio_line_id_idx` ON `playtest_audio_occurrences` (`line_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `playtest_audio_evening_idx` ON `playtest_audio_occurrences` (`evening_date`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `playtest_host_line_reviews` (
	`id` text PRIMARY KEY NOT NULL,
	`line_id` text NOT NULL,
	`occurrence_id` text,
	`rating_relevance` integer,
	`rating_humor` integer,
	`rating_intonation` integer,
	`rating_audio_quality` integer,
	`rating_overall` integer,
	`duration_verdict` text,
	`frequency_verdict` text,
	`decision` text,
	`comment` text,
	`created_at` text NOT NULL,
	`updated_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `playtest_reviews_line_id_idx` ON `playtest_host_line_reviews` (`line_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `playtest_reviews_occurrence_id_idx` ON `playtest_host_line_reviews` (`occurrence_id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `playtest_question_records` (
	`id` text PRIMARY KEY NOT NULL,
	`game_id` text NOT NULL,
	`round_index` integer NOT NULL,
	`round_type` text NOT NULL,
	`question_index` integer NOT NULL,
	`question_id` text NOT NULL,
	`theme` text,
	`category` text NOT NULL,
	`difficulty` text NOT NULL,
	`text_screen` text NOT NULL,
	`choices_json` text NOT NULL,
	`correct_index` integer,
	`answers_json` text DEFAULT '[]' NOT NULL,
	`total_points_gained` integer DEFAULT 0 NOT NULL,
	`total_points_lost` integer DEFAULT 0 NOT NULL,
	`no_answer_count` integer DEFAULT 0 NOT NULL,
	`success_rate_pct` real DEFAULT 0 NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`game_id`) REFERENCES `playtest_sessions`(`game_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `playtest_qrec_game_round_q_idx` ON `playtest_question_records` (`game_id`, `round_index`, `question_index`, `question_id`);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `playtest_qrec_question_id_idx` ON `playtest_question_records` (`question_id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `playtest_question_flags` (
	`id` text PRIMARY KEY NOT NULL,
	`question_id` text NOT NULL,
	`game_id` text,
	`flag` text NOT NULL,
	`comment` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `playtest_qflags_question_id_idx` ON `playtest_question_flags` (`question_id`);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `playtest_tech_samples` (
	`id` text PRIMARY KEY NOT NULL,
	`game_id` text NOT NULL,
	`event_kind` text NOT NULL,
	`timestamp_ms` integer NOT NULL,
	`avg_fps` real,
	`min_fps` real,
	`one_percent_low_fps` real,
	`avg_frame_ms` real,
	`p50_frame_ms` real,
	`p95_frame_ms` real,
	`p99_frame_ms` real,
	`long_frames_count` integer,
	`draw_calls` integer,
	`triangles` integer,
	`quality` text,
	`stage3d_enabled` integer,
	`width` integer,
	`height` integer,
	`pixel_ratio` real,
	`detail` text,
	`asset_path` text,
	`payload_json` text DEFAULT '{}' NOT NULL,
	FOREIGN KEY (`game_id`) REFERENCES `playtest_sessions`(`game_id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `playtest_tech_game_ts_idx` ON `playtest_tech_samples` (`game_id`, `timestamp_ms`);
