-- One-time opt-in and conservative local monthly reservation ledger.
CREATE TABLE IF NOT EXISTS market_autoverify_settings (
 id INTEGER PRIMARY KEY CHECK(id=1), enabled INTEGER NOT NULL DEFAULT 0,
 budget_cents INTEGER NOT NULL DEFAULT 200 CHECK(budget_cents BETWEEN 3 AND 300)
);
INSERT OR IGNORE INTO market_autoverify_settings(id) VALUES(1);
CREATE TABLE IF NOT EXISTS market_autoverify_jobs (
 order_id TEXT PRIMARY KEY, state TEXT NOT NULL, targets TEXT NOT NULL,
 observations TEXT NOT NULL DEFAULT '[]', run_id TEXT,
 reserved_cents INTEGER NOT NULL DEFAULT 0, month TEXT NOT NULL,
 reason TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, next_poll_at TEXT
);
CREATE INDEX IF NOT EXISTS market_autoverify_month ON market_autoverify_jobs(month);
CREATE INDEX IF NOT EXISTS market_autoverify_pending ON market_autoverify_jobs(state,next_poll_at);
CREATE TABLE IF NOT EXISTS market_autoverify_cache (
 asin TEXT PRIMARY KEY, observed_at TEXT NOT NULL, observation TEXT NOT NULL
);
