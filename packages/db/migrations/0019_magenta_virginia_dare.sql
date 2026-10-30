DROP INDEX IF EXISTS "projects_org";--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "environments_project_type" ON "environments" USING btree ("project_id","type");--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "projects_org_origin" ON "projects" USING btree ("org_id","origin");