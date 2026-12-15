ALTER TABLE market_orders ADD COLUMN requested_qty INTEGER NOT NULL DEFAULT 1 CHECK(requested_qty BETWEEN 1 AND 20);
ALTER TABLE market_orders ADD COLUMN quote_expires_at TEXT;
