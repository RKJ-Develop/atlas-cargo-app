-- Existing listings are held until direct-delivery eligibility is reconfirmed.
ALTER TABLE market_catalog ADD COLUMN direct_zip TEXT;
ALTER TABLE market_catalog ADD COLUMN direct_verified_at TEXT;
-- Existing order history remains unchanged; new orders explicitly use direct shipping.
ALTER TABLE market_orders ADD COLUMN fulfillment TEXT NOT NULL DEFAULT 'legacy_freight';
