CREATE TABLE IF NOT EXISTS "org_usage" (
	"org_id" uuid NOT NULL,
	"period_start" timestamp with time zone NOT NULL,
	"scans" integer DEFAULT 0 NOT NULL,
	"ai_micro_usd" bigint DEFAULT 0 NOT NULL,
	"ai_calls" integer DEFAULT 0 NOT NULL,
	"ai_warned_at" timestamp with time zone,
	CONSTRAINT "org_usage_org_id_period_start_pk" PRIMARY KEY("org_id","period_start")
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "org_usage" ADD CONSTRAINT "org_usage_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
-- Proov's own workspace (made by the local tools, packages/pipeline/src/project.ts) is never sold: no plan limits.
UPDATE "organizations" SET "plan" = 'internal' WHERE "name" = 'Local workspace';
