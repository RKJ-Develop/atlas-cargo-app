CREATE TABLE IF NOT EXISTS atlas_assistant_faq (
 key TEXT PRIMARY KEY, phrases TEXT NOT NULL, es TEXT NOT NULL, en TEXT NOT NULL,
 enabled INTEGER NOT NULL CHECK(enabled IN (0,1)), expires_at TEXT, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS atlas_assistant_tickets (
 id TEXT PRIMARY KEY, customer_id TEXT NOT NULL, topic TEXT NOT NULL, message TEXT NOT NULL,
 reply TEXT, status TEXT NOT NULL CHECK(status IN ('open','answered')), created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS atlas_assistant_ticket_customer ON atlas_assistant_tickets(customer_id,created_at);
CREATE INDEX IF NOT EXISTS atlas_assistant_ticket_status ON atlas_assistant_tickets(status,updated_at);
CREATE TABLE IF NOT EXISTS atlas_assistant_feedback (
 customer_id TEXT NOT NULL, day TEXT NOT NULL, topic TEXT NOT NULL, helpful INTEGER NOT NULL CHECK(helpful IN (0,1)),
 PRIMARY KEY(customer_id,day,topic)
);
