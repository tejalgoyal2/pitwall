-- Questions asked to the engineer (Q&A mode). `who` is a daily-salted hash of the
-- visitor's IP, used only for rate limiting the free model quota.
CREATE TABLE IF NOT EXISTS ask_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  race_id INTEGER, lap INTEGER, driver TEXT, question TEXT,
  source TEXT, provider TEXT, model TEXT, ms INTEGER, tools INTEGER, who TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS ask_log_time ON ask_log (created_at);
