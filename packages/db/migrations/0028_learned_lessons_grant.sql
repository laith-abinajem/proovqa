-- Shared anonymous lessons, no organization column: the API role reads them for a report's
-- "learned from other scans" section; only the scan worker (owner connection) writes them.
GRANT SELECT ON learned_lessons TO proov_api;
