CREATE TABLE IF NOT EXISTS group_report_cache (
  cache_key TEXT PRIMARY KEY,
  group_id TEXT NOT NULL,
  writing_json TEXT NOT NULL,
  generated_at TEXT NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS group_report_attempts (
  id TEXT PRIMARY KEY,
  cache_key TEXT NOT NULL,
  group_id TEXT NOT NULL,
  day TEXT NOT NULL,
  created_at TEXT NOT NULL,
  status TEXT NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS group_report_inflight ON group_report_attempts(cache_key) WHERE status = 'pending';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS group_report_daily ON group_report_attempts(day, group_id);
