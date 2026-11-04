CREATE TABLE IF NOT EXISTS "ticket_triggers" (
	"project_id" uuid PRIMARY KEY NOT NULL,
	"enabled" boolean DEFAULT true NOT NULL,
	"status" text,
	"label" text,
	"test_url" text NOT NULL,
	"env_type" text DEFAULT 'production' NOT NULL,
	"comment_back" boolean DEFAULT true NOT NULL,
	"secret_hash" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
DO $$ BEGIN
 ALTER TABLE "ticket_triggers" ADD CONSTRAINT "ticket_triggers_project_id_projects_id_fk" FOREIGN KEY ("project_id") REFERENCES "public"."projects"("id") ON DELETE cascade ON UPDATE no action;
EXCEPTION
 WHEN duplicate_object THEN null;
END $$;
--> statement-breakpoint
-- One site's setting, held to its organization like issue_trackers (migration 0024).
GRANT SELECT, INSERT, UPDATE, DELETE ON ticket_triggers TO proov_api;
--> statement-breakpoint
ALTER TABLE ticket_triggers ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY one_organization ON ticket_triggers USING (project_id IN (SELECT id FROM projects)) WITH CHECK (project_id IN (SELECT id FROM projects));
