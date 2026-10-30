DROP INDEX IF EXISTS "sent_issues_once";--> statement-breakpoint
ALTER TABLE "sent_issues" ADD COLUMN "target" text DEFAULT '' NOT NULL;--> statement-breakpoint
-- Issues sent before this column: the target (the tracker's label, as trackerLabel writes it) read back from the issue's own address.
UPDATE "sent_issues" SET "target" = coalesce(CASE "tracker"
  WHEN 'github' THEN 'GitHub · ' || substring("url" from '^https://github\.com/([^/]+/[^/]+)/issues/')
  WHEN 'jira' THEN 'Jira · ' || split_part("key", '-', 1) || ' on ' || substring("url" from '^https?://([^/]+)/')
  WHEN 'linear' THEN 'Linear · team ' || split_part("key", '-', 1)
  END, '');--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "sent_issues_once" ON "sent_issues" USING btree ("project_id","fingerprint","target");