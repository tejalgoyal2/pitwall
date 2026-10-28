CREATE TABLE IF NOT EXISTS scores (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  race_id INTEGER NOT NULL,
  driver TEXT NOT NULL,
  name TEXT NOT NULL,
  mode TEXT NOT NULL DEFAULT 'solo',
  stops TEXT NOT NULL,
  delta REAL NOT NULL,
  finish_pos INTEGER,
  real_pos INTEGER,
  ai_delta REAL,
  legal INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE INDEX IF NOT EXISTS scores_race ON scores(race_id, delta);
CREATE TABLE IF NOT EXISTS engineer_cache (
  k TEXT PRIMARY KEY,
  v TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
CREATE TABLE IF NOT EXISTS agent_log (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  race_id INTEGER, lap INTEGER, driver TEXT, call TEXT, compound TEXT, source TEXT, provider TEXT, model TEXT, ms INTEGER,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);
