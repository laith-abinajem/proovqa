CREATE TABLE IF NOT EXISTS "site_logins" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"project_id" uuid NOT NULL,
	"role" text NOT NULL,
	"login_url" text NOT NULL,
	"username" text NOT NULL,
	"secret" jsonb NOT NULL,
	"last_used_at" timestamp with time zone,
	"last_ok" boolean,
	"last_message" text,
	"delete_after" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "page_results" ADD COLUMN "role" text;--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "site_logins" ADD CONSTRAINT "site_logins_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "site_logins_project_role" ON "site_logins" USING btree ("project_id","role");