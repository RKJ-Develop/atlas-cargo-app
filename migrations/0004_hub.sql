CREATE TABLE IF NOT EXISTS market_hub (id INTEGER PRIMARY KEY CHECK(id=1), address TEXT NOT NULL, postal TEXT NOT NULL, courier_cents INTEGER NOT NULL, updated_at TEXT NOT NULL);
ALTER TABLE market_orders ADD COLUMN hub_address TEXT;
ALTER TABLE market_orders ADD COLUMN hub_postal TEXT;
ALTER TABLE market_orders ADD COLUMN hub_verified_at TEXT;
ALTER TABLE market_orders ADD COLUMN courier_cents INTEGER NOT NULL DEFAULT 0;
ALTER TABLE market_orders ADD COLUMN delivery_mode TEXT NOT NULL DEFAULT 'courier';
ALTER TABLE market_orders ADD COLUMN courier_ref TEXT;
ALTER TABLE market_orders ADD COLUMN delivery_ref TEXT;
