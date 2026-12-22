CREATE TABLE `feeds` (
	`board` text PRIMARY KEY NOT NULL,
	`attempt` text NOT NULL,
	`updated` text,
	`issue` text,
	`total` integer DEFAULT 0 NOT NULL,
	`items` text DEFAULT '[]' NOT NULL,
	`highlights` text DEFAULT '[]' NOT NULL,
	`arrivals` text DEFAULT '[]' NOT NULL
);
