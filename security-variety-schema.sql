-- Idempotent additive Alpha 0.34 migration; existing accounts and orders preserved.
CREATE TABLE IF NOT EXISTS market_popularity (
 asin TEXT PRIMARY KEY REFERENCES market_catalog(asin),
 purchases INTEGER NOT NULL CHECK(purchases>0), best_seller INTEGER NOT NULL DEFAULT 0,
 reviews_count INTEGER NOT NULL DEFAULT 0, observed_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS market_popularity_age ON market_popularity(observed_at);
CREATE TABLE IF NOT EXISTS atlas_owner_sessions (
 token_hash TEXT PRIMARY KEY, secret_version TEXT NOT NULL, expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS atlas_security_events (
 id TEXT PRIMARY KEY, actor_id TEXT NOT NULL, actor_role TEXT NOT NULL,
 action TEXT NOT NULL, outcome TEXT NOT NULL, occurred_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS atlas_security_events_time ON atlas_security_events(occurred_at DESC);
CREATE TABLE IF NOT EXISTS atlas_customer_recovery (
 customer_id TEXT PRIMARY KEY, recovery_hash TEXT NOT NULL, updated_at TEXT NOT NULL
);
