CREATE TABLE IF NOT EXISTS market_catalog (
 id INTEGER PRIMARY KEY AUTOINCREMENT, asin TEXT NOT NULL UNIQUE, name_es TEXT NOT NULL, name_en TEXT NOT NULL, category TEXT NOT NULL, cost_cents INTEGER NOT NULL CHECK(cost_cents BETWEEN 1 AND 15384), image TEXT NOT NULL, updated_at TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN(0,1))
);
CREATE TABLE IF NOT EXISTS market_orders (
 id TEXT PRIMARY KEY, token_hash TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'requested', items TEXT NOT NULL, custom_url TEXT, description TEXT, merchandise_cents INTEGER, shipping_cents INTEGER, other_cents INTEGER, payment_ref TEXT, purchase_ref TEXT, created_at TEXT NOT NULL, updated_at TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 0
);
