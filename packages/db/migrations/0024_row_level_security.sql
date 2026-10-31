-- Row-level security (docs/04-roadmap.md § Accounts G): the second lock between customers, under
-- the API's own checks. The API runs every query of a signed-in request in a short transaction as
-- the role proov_api with app.org_id set (packages/db orgScoped); these policies let only that
-- organization's rows through, and nothing at all when the setting is missing. The owner role
-- (migrations, the scan worker, sign-in) is not subject to them: its work spans organizations.
DO $$ BEGIN
  CREATE ROLE proov_api NOLOGIN;
EXCEPTION WHEN duplicate_object THEN NULL;
END $$;
--> statement-breakpoint
GRANT proov_api TO CURRENT_USER;
--> statement-breakpoint
GRANT USAGE ON SCHEMA public TO proov_api;
--> statement-breakpoint
CREATE OR REPLACE FUNCTION app_org() RETURNS uuid LANGUAGE sql STABLE AS $$ SELECT nullif(current_setting('app.org_id', true), '')::uuid $$;
--> statement-breakpoint
-- What a signed-in request may touch at all (row-level security narrows it to one organization).
GRANT SELECT ON organizations, users TO proov_api;
--> statement-breakpoint
GRANT SELECT, INSERT, UPDATE, DELETE ON memberships, projects, api_keys, invites, org_usage, sessions, audit_log, environments, scans, pages, monitors, site_logins, site_access, issue_trackers, flows, sent_issues, domain_verifications, consent_records, findings, share_links, page_results, evidence TO proov_api;
--> statement-breakpoint
-- Shared or system tables: the queue (a scan is queued from a request), the shared learning counts and
-- the first-contact results. Sign-in tokens and limits are the owner's only.
GRANT SELECT, INSERT ON jobs, gatekeeper_checks TO proov_api;
--> statement-breakpoint
GRANT SELECT, UPDATE ON issue_patterns TO proov_api;
--> statement-breakpoint
ALTER TABLE organizations ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY one_organization ON organizations USING (id = app_org()) WITH CHECK (id = app_org());
--> statement-breakpoint
ALTER TABLE users ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY one_organization ON users USING (id IN (SELECT user_id FROM memberships)) WITH CHECK (id IN (SELECT user_id FROM memberships));
--> statement-breakpoint
ALTER TABLE memberships ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY one_organization ON memberships USING (org_id = app_org()) WITH CHECK (org_id = app_org());
--> statement-breakpoint
ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY one_organization ON projects USING (org_id = app_org()) WITH CHECK (org_id = app_org());
--> statement-breakpoint
ALTER TABLE api_keys ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY one_organization ON api_keys USING (org_id = app_org()) WITH CHECK (org_id = app_org());
--> statement-breakpoint
ALTER TABLE invites ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY one_organization ON invites USING (org_id = app_org()) WITH CHECK (org_id = app_org());
--> statement-breakpoint
ALTER TABLE org_usage ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY one_organization ON org_usage USING (org_id = app_org()) WITH CHECK (org_id = app_org());
--> statement-breakpoint
ALTER TABLE sessions ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY one_organization ON sessions USING (org_id = app_org()) WITH CHECK (org_id = app_org());
--> statement-breakpoint
ALTER TABLE audit_log ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY one_organization ON audit_log USING (org_id = app_org()) WITH CHECK (org_id = app_org());
--> statement-breakpoint
ALTER TABLE environments ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY one_organization ON environments USING (project_id IN (SELECT id FROM projects)) WITH CHECK (project_id IN (SELECT id FROM projects));
--> statement-breakpoint
ALTER TABLE scans ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY one_organization ON scans USING (project_id IN (SELECT id FROM projects)) WITH CHECK (project_id IN (SELECT id FROM projects));
--> statement-breakpoint
ALTER TABLE pages ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY one_organization ON pages USING (project_id IN (SELECT id FROM projects)) WITH CHECK (project_id IN (SELECT id FROM projects));
--> statement-breakpoint
ALTER TABLE monitors ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY one_organization ON monitors USING (project_id IN (SELECT id FROM projects)) WITH CHECK (project_id IN (SELECT id FROM projects));
--> statement-breakpoint
ALTER TABLE site_logins ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY one_organization ON site_logins USING (project_id IN (SELECT id FROM projects)) WITH CHECK (project_id IN (SELECT id FROM projects));
--> statement-breakpoint
ALTER TABLE site_access ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY one_organization ON site_access USING (project_id IN (SELECT id FROM projects)) WITH CHECK (project_id IN (SELECT id FROM projects));
--> statement-breakpoint
ALTER TABLE issue_trackers ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY one_organization ON issue_trackers USING (project_id IN (SELECT id FROM projects)) WITH CHECK (project_id IN (SELECT id FROM projects));
--> statement-breakpoint
ALTER TABLE flows ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY one_organization ON flows USING (project_id IN (SELECT id FROM projects)) WITH CHECK (project_id IN (SELECT id FROM projects));
--> statement-breakpoint
ALTER TABLE sent_issues ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY one_organization ON sent_issues USING (project_id IN (SELECT id FROM projects)) WITH CHECK (project_id IN (SELECT id FROM projects));
--> statement-breakpoint
ALTER TABLE domain_verifications ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY one_organization ON domain_verifications USING (project_id IN (SELECT id FROM projects)) WITH CHECK (project_id IN (SELECT id FROM projects));
--> statement-breakpoint
ALTER TABLE consent_records ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY one_organization ON consent_records USING (project_id IN (SELECT id FROM projects)) WITH CHECK (project_id IN (SELECT id FROM projects));
--> statement-breakpoint
ALTER TABLE findings ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY one_organization ON findings USING (scan_id IN (SELECT id FROM scans)) WITH CHECK (scan_id IN (SELECT id FROM scans));
--> statement-breakpoint
ALTER TABLE share_links ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY one_organization ON share_links USING (scan_id IN (SELECT id FROM scans)) WITH CHECK (scan_id IN (SELECT id FROM scans));
--> statement-breakpoint
ALTER TABLE page_results ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY one_organization ON page_results USING (scan_id IN (SELECT id FROM scans)) WITH CHECK (scan_id IN (SELECT id FROM scans));
--> statement-breakpoint
ALTER TABLE evidence ENABLE ROW LEVEL SECURITY;
--> statement-breakpoint
CREATE POLICY one_organization ON evidence USING (finding_id IN (SELECT id FROM findings)) WITH CHECK (finding_id IN (SELECT id FROM findings));
