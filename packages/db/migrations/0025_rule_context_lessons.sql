CREATE TABLE IF NOT EXISTS "rule_context_stats" (
	"rule_id" text NOT NULL,
	"context" text NOT NULL,
	"approved" integer DEFAULT 0 NOT NULL,
	"rejected" integer DEFAULT 0 NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "rule_context_stats_rule_id_context_pk" PRIMARY KEY("rule_id","context")
);
--> statement-breakpoint
ALTER TABLE "findings" ADD COLUMN "review_reason" jsonb;
--> statement-breakpoint
-- Shared counts, no organization column: the API role reads and counts, like issue_patterns.
GRANT SELECT, INSERT, UPDATE ON rule_context_stats TO proov_api;
