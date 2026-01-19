CREATE TABLE `apple_webhooks` (
	`id` text PRIMARY KEY NOT NULL,
	`notification_type` text,
	`subtype` text,
	`bundle_id` text,
	`original_transaction_id` text,
	`signed_payload` text NOT NULL,
	`decoded_payload` text,
	`processed` integer DEFAULT false,
	`error` text,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `idx_apple_webhooks_bundle_id` ON `apple_webhooks` (`bundle_id`);--> statement-breakpoint
CREATE INDEX `idx_apple_webhooks_original_transaction_id` ON `apple_webhooks` (`original_transaction_id`);--> statement-breakpoint
CREATE TABLE `apps` (
	`bundle_id` text PRIMARY KEY NOT NULL,
	`app_domain` text,
	`video_domain` text,
	`key_id` text,
	`issuer_id` text,
	`private_key` text,
	`shared_secret` text,
	`is_testing` integer DEFAULT false
);
--> statement-breakpoint
CREATE TABLE `contact_support` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text,
	`name` text,
	`email` text NOT NULL,
	`content` text NOT NULL,
	`status` text DEFAULT 'open',
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE TABLE `devices` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`idfv` text NOT NULL,
	`app_version` text,
	`bundle_id` text,
	`last_seen_at` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `devices_idfv_unique` ON `devices` (`idfv`);--> statement-breakpoint
CREATE INDEX `idx_devices_user_id` ON `devices` (`user_id`);--> statement-breakpoint
CREATE TABLE `refresh_tokens` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`token_hash` text NOT NULL,
	`user_id` text NOT NULL,
	`expires_at` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `refresh_tokens_token_hash_unique` ON `refresh_tokens` (`token_hash`);--> statement-breakpoint
CREATE INDEX `idx_refresh_tokens_user_id` ON `refresh_tokens` (`user_id`);--> statement-breakpoint
CREATE TABLE `shows` (
	`id` text PRIMARY KEY NOT NULL,
	`title` text NOT NULL,
	`folder_name` text NOT NULL,
	`thumbnail_url` text,
	`episode_count` integer DEFAULT 0 NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `shows_folder_name_unique` ON `shows` (`folder_name`);--> statement-breakpoint
CREATE TABLE `subscriptions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` text NOT NULL,
	`original_transaction_id` text NOT NULL,
	`latest_transaction_id` text NOT NULL,
	`product_id` text NOT NULL,
	`status` text NOT NULL,
	`expires_at` text NOT NULL,
	`purchased_at` text NOT NULL,
	`provider` text DEFAULT 'apple_app_store',
	`is_trial_period` integer DEFAULT false,
	`renew_disable_times` integer DEFAULT 0,
	`did_renew_times` integer DEFAULT 0,
	`resubscribe_times` integer DEFAULT 0,
	`updated_at` text NOT NULL,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX `subscriptions_original_transaction_id_unique` ON `subscriptions` (`original_transaction_id`);--> statement-breakpoint
CREATE INDEX `idx_subscriptions_user_id` ON `subscriptions` (`user_id`);--> statement-breakpoint
CREATE TABLE `system_settings` (
	`sname` text PRIMARY KEY NOT NULL,
	`svalue` text
);
--> statement-breakpoint
CREATE TABLE `transactions` (
	`id` text PRIMARY KEY NOT NULL,
	`user_id` text NOT NULL,
	`type` text NOT NULL,
	`provider` text NOT NULL,
	`provider_transaction_id` text NOT NULL,
	`product_id` text NOT NULL,
	`amount` integer NOT NULL,
	`currency` text DEFAULT 'USD' NOT NULL,
	`status` text NOT NULL,
	`metadata` text,
	`created_at` text NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `idx_transactions_user_id` ON `transactions` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `idx_transactions_provider_tx_id` ON `transactions` (`provider`,`provider_transaction_id`);--> statement-breakpoint
CREATE TABLE `users` (
	`id` text PRIMARY KEY NOT NULL,
	`apple_user_id` text,
	`email` text,
	`name` text,
	`profile_image_url` text,
	`country` text,
	`currency` text,
	`language` text,
	`bio` text,
	`is_apple_login` integer DEFAULT false,
	`is_test_user` integer DEFAULT false,
	`coin_balance` integer DEFAULT 0 NOT NULL,
	`app_domain` text,
	`bundle_id` text,
	`updated_at` text NOT NULL,
	`created_at` text NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `users_apple_user_id_unique` ON `users` (`apple_user_id`);