-- Additive, idempotent migration. Existing orders and purchase simulation records are untouched.
CREATE TABLE IF NOT EXISTS market_procurement (
  order_id TEXT PRIMARY KEY,
  order_version INTEGER NOT NULL,
  state TEXT NOT NULL CHECK (state IN ('in_review','uncertain','released','completed')),
  attempt INTEGER NOT NULL DEFAULT 1 CHECK (attempt > 0),
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL,
  actual_supplier_cents INTEGER,
  test_reference TEXT UNIQUE
);
