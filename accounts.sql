-- Additive and idempotent. Alpha accounts and member entitlements are test-only.
CREATE TABLE IF NOT EXISTS atlas_customers (
 id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, access_hash TEXT NOT NULL,
 created_at TEXT NOT NULL, member_since TEXT, membership_active INTEGER NOT NULL DEFAULT 0 CHECK(membership_active IN(0,1))
);
CREATE TABLE IF NOT EXISTS atlas_sessions (
 token_hash TEXT PRIMARY KEY, customer_id TEXT NOT NULL REFERENCES atlas_customers(id) ON DELETE CASCADE, expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS atlas_session_customer ON atlas_sessions(customer_id);
CREATE TABLE IF NOT EXISTS atlas_auth_limits (
 key TEXT PRIMARY KEY, bucket INTEGER NOT NULL, attempts INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS atlas_addresses (
 id TEXT PRIMARY KEY, customer_id TEXT NOT NULL REFERENCES atlas_customers(id) ON DELETE CASCADE,
 label TEXT NOT NULL, recipient TEXT NOT NULL, phone TEXT NOT NULL, address TEXT NOT NULL, neighborhood TEXT NOT NULL,
 created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS atlas_address_customer ON atlas_addresses(customer_id);
CREATE TABLE IF NOT EXISTS atlas_account_orders (
 order_id TEXT PRIMARY KEY REFERENCES market_orders(id), customer_id TEXT NOT NULL REFERENCES atlas_customers(id),
 delivery_snapshot TEXT, linked_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS atlas_order_owner ON atlas_account_orders(customer_id);
CREATE TABLE IF NOT EXISTS atlas_favorites (
 customer_id TEXT NOT NULL REFERENCES atlas_customers(id) ON DELETE CASCADE, product_id INTEGER NOT NULL,
 PRIMARY KEY(customer_id,product_id)
);
CREATE TABLE IF NOT EXISTS atlas_freight_requests (
 id TEXT PRIMARY KEY, customer_id TEXT NOT NULL REFERENCES atlas_customers(id),
 details TEXT NOT NULL, priority INTEGER NOT NULL CHECK(priority IN(0,1)),
 status TEXT NOT NULL DEFAULT 'requested' CHECK(status IN('requested','reviewed','waitlisted','closed')), created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS atlas_freight_queue ON atlas_freight_requests(status,priority DESC,created_at);
CREATE TABLE IF NOT EXISTS atlas_bulk_offers (
 month TEXT PRIMARY KEY, description TEXT NOT NULL, eligible_skus TEXT NOT NULL,
 discount_percent INTEGER NOT NULL CHECK(discount_percent BETWEEN 1 AND 10),
 max_cop INTEGER NOT NULL CHECK(max_cop BETWEEN 1000 AND 20000), enabled INTEGER NOT NULL CHECK(enabled IN(0,1))
);
CREATE TABLE IF NOT EXISTS atlas_member_codes (
 customer_id TEXT NOT NULL REFERENCES atlas_customers(id), month TEXT NOT NULL REFERENCES atlas_bulk_offers(month),
 code TEXT NOT NULL UNIQUE, used_at TEXT, used_sku TEXT, PRIMARY KEY(customer_id,month)
);
