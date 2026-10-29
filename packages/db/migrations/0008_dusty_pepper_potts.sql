CREATE TABLE IF NOT EXISTS "site_access" (
	"project_id" uuid PRIMARY KEY NOT NULL,
	"bypass_header" text,
	"bypass_secret" jsonb,
	"basic_auth" jsonb,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "site_logins" ADD COLUMN "kind" text DEFAULT 'password' NOT NULL;--> statement-breakpoint
ALTER TABLE "site_logins" ADD COLUMN "session_expires_at" timestamp with time zone;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "site_access" ADD CONSTRAINT "site_access_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
