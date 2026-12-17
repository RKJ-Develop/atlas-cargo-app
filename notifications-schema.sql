-- Additive D1 notification event history. No order, customer or ticket data is modified.
CREATE TABLE IF NOT EXISTS atlas_customer_notices (
 customer_id TEXT NOT NULL, event_id TEXT NOT NULL, kind TEXT NOT NULL CHECK(kind IN ('order','freight','support')),
 entity_id TEXT NOT NULL, state TEXT NOT NULL, source_version INTEGER, occurred_at TEXT NOT NULL, read_at TEXT,
 PRIMARY KEY(customer_id,event_id)
);
CREATE INDEX IF NOT EXISTS atlas_notices_recent ON atlas_customer_notices(customer_id,occurred_at DESC,event_id);
CREATE INDEX IF NOT EXISTS atlas_notices_entity ON atlas_customer_notices(customer_id,kind,entity_id);
CREATE TABLE IF NOT EXISTS atlas_offer_notice_reads (
 customer_id TEXT NOT NULL, month TEXT NOT NULL, read_at TEXT NOT NULL,
 PRIMARY KEY(customer_id,month)
);
-- Capture only new account links and actual order status transitions/quote revisions.
CREATE TRIGGER IF NOT EXISTS atlas_notice_order_link AFTER INSERT ON atlas_account_orders
BEGIN
 INSERT OR IGNORE INTO atlas_customer_notices(customer_id,event_id,kind,entity_id,state,source_version,occurred_at)
 SELECT NEW.customer_id,'order:'||o.id||':'||o.version,'order',o.id,o.status,o.version,
 COALESCE(o.updated_at,o.created_at,NEW.linked_at) FROM market_orders o WHERE o.id=NEW.order_id;
END;
CREATE TRIGGER IF NOT EXISTS atlas_notice_order_update AFTER UPDATE OF status,version ON market_orders
WHEN OLD.status<>NEW.status OR (NEW.status='quoted' AND OLD.version<>NEW.version)
BEGIN
 INSERT OR IGNORE INTO atlas_customer_notices(customer_id,event_id,kind,entity_id,state,source_version,occurred_at)
 SELECT a.customer_id,'order:'||NEW.id||':'||NEW.version,'order',NEW.id,NEW.status,NEW.version,NEW.updated_at
 FROM atlas_account_orders a WHERE a.order_id=NEW.id;
END;
CREATE TRIGGER IF NOT EXISTS atlas_notice_freight_insert AFTER INSERT ON atlas_freight_requests
BEGIN
 INSERT OR IGNORE INTO atlas_customer_notices(customer_id,event_id,kind,entity_id,state,occurred_at)
 VALUES(NEW.customer_id,'freight:'||NEW.id||':'||NEW.status,'freight',NEW.id,NEW.status,NEW.created_at);
END;
CREATE TRIGGER IF NOT EXISTS atlas_notice_freight_update AFTER UPDATE OF status ON atlas_freight_requests
WHEN OLD.status<>NEW.status
BEGIN
 INSERT OR IGNORE INTO atlas_customer_notices(customer_id,event_id,kind,entity_id,state,occurred_at)
 VALUES(NEW.customer_id,'freight:'||NEW.id||':'||lower(hex(randomblob(8))),'freight',NEW.id,NEW.status,strftime('%Y-%m-%dT%H:%M:%fZ','now'));
END;
CREATE TRIGGER IF NOT EXISTS atlas_notice_support_reply AFTER UPDATE OF status ON atlas_assistant_tickets
WHEN NEW.status='answered' AND OLD.status<>'answered'
BEGIN
 INSERT OR IGNORE INTO atlas_customer_notices(customer_id,event_id,kind,entity_id,state,occurred_at)
 VALUES(NEW.customer_id,'support:'||NEW.id,'support',NEW.id,'answered',NEW.updated_at);
END;
-- Seed only the most recent state known for pre-update records; do not fabricate history.
INSERT OR IGNORE INTO atlas_customer_notices(customer_id,event_id,kind,entity_id,state,source_version,occurred_at)
SELECT a.customer_id,'order:'||o.id||':'||o.version,'order',o.id,o.status,o.version,COALESCE(o.updated_at,o.created_at,a.linked_at)
FROM atlas_account_orders a JOIN market_orders o ON o.id=a.order_id
WHERE NOT EXISTS(SELECT 1 FROM atlas_customer_notices n WHERE n.customer_id=a.customer_id AND n.kind='order' AND n.entity_id=o.id);
INSERT OR IGNORE INTO atlas_customer_notices(customer_id,event_id,kind,entity_id,state,occurred_at)
SELECT f.customer_id,'freight:'||f.id||':'||f.status,'freight',f.id,f.status, CASE WHEN f.status='requested' THEN f.created_at ELSE '' END
FROM atlas_freight_requests f
WHERE NOT EXISTS(SELECT 1 FROM atlas_customer_notices n WHERE n.customer_id=f.customer_id AND n.kind='freight' AND n.entity_id=f.id);
INSERT OR IGNORE INTO atlas_customer_notices(customer_id,event_id,kind,entity_id,state,occurred_at)
SELECT customer_id,'support:'||id,'support',id,'answered',updated_at FROM atlas_assistant_tickets WHERE status='answered';
