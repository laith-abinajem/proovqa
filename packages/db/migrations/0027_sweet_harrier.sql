CREATE TABLE IF NOT EXISTS "learned_lessons" (
	"id" text PRIMARY KEY NOT NULL,
	"lesson" jsonb NOT NULL,
	"simhash" text NOT NULL,
	"exact_key" text NOT NULL,
	"status" text DEFAULT 'pending' NOT NULL,
	"seen" integer DEFAULT 1 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL
);
