CREATE TABLE IF NOT EXISTS "missed_reports" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"org_id" uuid NOT NULL,
	"scan_id" uuid,
	"page_url" text,
	"description" text NOT NULL,
	"created_by" uuid,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "missed_reports" ADD CONSTRAINT "missed_reports_org_id_organizations_id_fk" FOREIGN KEY ("org_id") REFERENCES "public"."organizations"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "missed_reports" ADD CONSTRAINT "missed_reports_scan_id_scans_id_fk" FOREIGN KEY ("scan_id") REFERENCES "public"."scans"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "missed_reports" ADD CONSTRAINT "missed_reports_created_by_users_id_fk" FOREIGN KEY ("created_by") REFERENCES "public"."users"("id") ON DELETE set null ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "missed_reports_org" ON "missed_reports" USING btree ("org_id","created_at");
--> statement-breakpoint
GRANT SELECT, INSERT, DELETE ON missed_reports TO proov_api;
--> statement-breakpoint
ALTER TABLE missed_reports ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY one_organization ON missed_reports USING (org_id = app_org()) WITH CHECK (org_id = app_org());
