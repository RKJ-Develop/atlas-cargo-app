CREATE TABLE IF NOT EXISTS market_drafts (
 id TEXT PRIMARY KEY, name_en TEXT NOT NULL, name_es TEXT NOT NULL, category TEXT NOT NULL, search_term TEXT NOT NULL,
 url TEXT, cost_cents INTEGER, image TEXT, status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','published')), updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS market_images (
 id TEXT PRIMARY KEY, mime TEXT NOT NULL, bytes BLOB NOT NULL, created_at TEXT NOT NULL
);
