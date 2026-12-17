-- Public-to-selected-account announcements. No account/market/order content is copied.
CREATE TABLE IF NOT EXISTS atlas_announcements(
 id TEXT PRIMARY KEY, revision INTEGER NOT NULL DEFAULT 1,
 category TEXT NOT NULL CHECK(category IN ('sale','discount','freight','service','general')),
 audience TEXT NOT NULL CHECK(audience IN ('all','plus','freight')),
 title_es TEXT NOT NULL, title_en TEXT NOT NULL, body_es TEXT NOT NULL, body_en TEXT NOT NULL,
 cta TEXT NOT NULL CHECK(cta IN ('none','market360','freight360','plus','calendar','help')),
 expires_at TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('draft','published','withdrawn')),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, published_at TEXT, withdrawn_at TEXT, push_requested INTEGER NOT NULL DEFAULT 0
);
CREATE INDEX IF NOT EXISTS atlas_announcements_active ON atlas_announcements(state,published_at DESC,expires_at);
CREATE TABLE IF NOT EXISTS atlas_announcement_reads(
 announcement_id TEXT NOT NULL, customer_id TEXT NOT NULL, read_at TEXT NOT NULL,
 PRIMARY KEY(announcement_id,customer_id)
);
CREATE INDEX IF NOT EXISTS atlas_announcement_reads_owner ON atlas_announcement_reads(customer_id,announcement_id);
CREATE TABLE IF NOT EXISTS atlas_push_subscriptions(
 id TEXT PRIMARY KEY, customer_id TEXT NOT NULL, session_hash TEXT NOT NULL,
 endpoint TEXT NOT NULL, p256dh TEXT NOT NULL, auth TEXT NOT NULL, lang TEXT NOT NULL,
 updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS atlas_push_owner ON atlas_push_subscriptions(customer_id,session_hash);
CREATE TABLE IF NOT EXISTS atlas_announcement_push(
 announcement_id TEXT NOT NULL, subscription_id TEXT NOT NULL, session_hash TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('pending','sending','accepted','failed','unknown','skipped')),
 updated_at TEXT NOT NULL, PRIMARY KEY(announcement_id,subscription_id)
);
CREATE INDEX IF NOT EXISTS atlas_push_pending ON atlas_announcement_push(state,updated_at);
