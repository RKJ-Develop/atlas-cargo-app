CREATE TABLE IF NOT EXISTS market_enrichment (
 asin TEXT PRIMARY KEY REFERENCES market_catalog(asin), details TEXT NOT NULL, observed_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS market_catalog_jobs (
 id TEXT PRIMARY KEY, kind TEXT NOT NULL CHECK(kind IN ('discovery','enrichment')), category TEXT, targets TEXT NOT NULL DEFAULT '[]', run_id TEXT, dataset_id TEXT, state TEXT NOT NULL, records TEXT NOT NULL DEFAULT '[]', cursor INTEGER NOT NULL DEFAULT 0, outcomes TEXT NOT NULL DEFAULT '[]', created_at TEXT NOT NULL, updated_at TEXT NOT NULL, error TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS market_catalog_one_job ON market_catalog_jobs((1)) WHERE state IN ('starting','running','ready','busy','start_unknown');
