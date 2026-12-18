-- Internal Ops AI only: no prompts or responses stored.
CREATE TABLE IF NOT EXISTS atlas_ops_ai_config(
 id INTEGER PRIMARY KEY CHECK(id=1), enabled INTEGER NOT NULL DEFAULT 0 CHECK(enabled IN(0,1)),
 daily_limit INTEGER NOT NULL DEFAULT 25 CHECK(daily_limit BETWEEN 1 AND 30),
 updated_at TEXT
);
INSERT OR IGNORE INTO atlas_ops_ai_config(id) VALUES(1);
CREATE TABLE IF NOT EXISTS atlas_ops_ai_usage(
 day_utc TEXT PRIMARY KEY, attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 30)
);
