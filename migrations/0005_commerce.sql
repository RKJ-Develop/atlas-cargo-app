-- Search-derived candidates are distinct from manually delivery-verified stock.
ALTER TABLE market_catalog ADD COLUMN country_observed_at TEXT;
ALTER TABLE market_catalog ADD COLUMN country_delivery_text TEXT;
CREATE TABLE IF NOT EXISTS market_source_budget(month TEXT PRIMARY KEY, reserved_cents INTEGER NOT NULL CHECK(reserved_cents>=0));
CREATE TABLE IF NOT EXISTS market_purchase_policy(id INTEGER PRIMARY KEY CHECK(id=1), enabled INTEGER NOT NULL DEFAULT 0, order_cap_cents INTEGER NOT NULL, daily_cap_cents INTEGER NOT NULL);
INSERT OR IGNORE INTO market_purchase_policy(id,enabled,order_cap_cents,daily_cap_cents) VALUES(1,0,20000,50000);
CREATE TABLE IF NOT EXISTS market_purchase_intents(order_id TEXT PRIMARY KEY, order_version INTEGER NOT NULL, simulated_cents INTEGER NOT NULL, created_at TEXT NOT NULL, mode TEXT NOT NULL CHECK(mode='simulation'));
