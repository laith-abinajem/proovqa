CREATE TABLE IF NOT EXISTS "issue_patterns" (
	"rule_id" text PRIMARY KEY NOT NULL,
	"category" text NOT NULL,
	"severity" text NOT NULL,
	"title" text NOT NULL,
	"sites_seen" integer DEFAULT 0 NOT NULL,
	"occurrences" integer DEFAULT 0 NOT NULL,
	"approved" integer DEFAULT 0 NOT NULL,
	"rejected" integer DEFAULT 0 NOT NULL,
	"last_seen_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "jobs" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"type" text NOT NULL,
	"payload" jsonb NOT NULL,
	"status" text DEFAULT 'queued' NOT NULL,
	"attempts" integer DEFAULT 0 NOT NULL,
	"last_error" text,
	"locked_at" timestamp with time zone,
	"run_after" timestamp with time zone DEFAULT now() NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "findings" ADD COLUMN "rule_id" text;--> statement-breakpoint
ALTER TABLE "findings" ADD COLUMN "affected_pages" integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE "page_results" ADD COLUMN "http_status" integer;--> statement-breakpoint
ALTER TABLE "page_results" ADD COLUMN "screenshots" jsonb;--> statement-breakpoint
ALTER TABLE "page_results" ADD COLUMN "metrics" jsonb;--> statement-breakpoint
ALTER TABLE "page_results" ADD COLUMN "not_tested_reason" text;--> statement-breakpoint
ALTER TABLE "pages" ADD COLUMN "url" text;--> statement-breakpoint
ALTER TABLE "pages" ADD COLUMN "title" text;--> statement-breakpoint
ALTER TABLE "projects" ADD COLUMN "origin" text;--> statement-breakpoint
ALTER TABLE "scans" ADD COLUMN "target" text;--> statement-breakpoint
ALTER TABLE "scans" ADD COLUMN "options" jsonb;--> statement-breakpoint
ALTER TABLE "scans" ADD COLUMN "progress" jsonb;--> statement-breakpoint
ALTER TABLE "scans" ADD COLUMN "checklist" jsonb;--> statement-breakpoint
ALTER TABLE "scans" ADD COLUMN "profile" jsonb;--> statement-breakpoint
ALTER TABLE "scans" ADD COLUMN "scores" jsonb;--> statement-breakpoint
ALTER TABLE "scans" ADD COLUMN "coverage" jsonb;--> statement-breakpoint
ALTER TABLE "scans" ADD COLUMN "error" text;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "jobs_status" ON "jobs" USING btree ("status","run_after");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "projects_origin" ON "projects" USING btree ("origin");