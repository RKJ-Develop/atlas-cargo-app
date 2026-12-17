-- Additive freight planning. Existing customers, orders and freight requests remain unchanged.
CREATE TABLE IF NOT EXISTS atlas_container_members (
 customer_id TEXT PRIMARY KEY, member_no TEXT NOT NULL UNIQUE
);
INSERT OR IGNORE INTO atlas_container_members(customer_id,member_no)
 SELECT id,'AM-'||upper(hex(randomblob(8))) FROM atlas_customers;
CREATE TABLE IF NOT EXISTS atlas_container_shipments (
 id TEXT PRIMARY KEY, label TEXT NOT NULL, origin TEXT NOT NULL, destination TEXT NOT NULL,
 departure TEXT NOT NULL, eta TEXT NOT NULL, container_type TEXT NOT NULL,
 rows INTEGER NOT NULL CHECK(rows BETWEEN 1 AND 24), cols INTEGER NOT NULL CHECK(cols BETWEEN 1 AND 6),
 length_cm INTEGER NOT NULL CHECK(length_cm BETWEEN 100 AND 1500),
 width_cm INTEGER NOT NULL CHECK(width_cm BETWEEN 100 AND 300),
 height_cm INTEGER NOT NULL CHECK(height_cm BETWEEN 100 AND 320),
 payload_kg INTEGER NOT NULL CHECK(payload_kg BETWEEN 1 AND 40000),
 status TEXT NOT NULL DEFAULT 'draft' CHECK(status IN ('draft','open','closed','departed','arrived','canceled')),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS atlas_container_slots (
 shipment_id TEXT NOT NULL, cell INTEGER NOT NULL, zone TEXT NOT NULL DEFAULT 'standard' CHECK(zone IN ('standard','plus','blocked')),
 booking_id TEXT, PRIMARY KEY(shipment_id,cell)
);
CREATE INDEX IF NOT EXISTS atlas_container_slot_booking ON atlas_container_slots(booking_id);
CREATE TABLE IF NOT EXISTS atlas_container_bookings (
 id TEXT PRIMARY KEY, shipment_id TEXT NOT NULL, customer_id TEXT NOT NULL,
 cells TEXT NOT NULL, cell_count INTEGER NOT NULL CHECK(cell_count BETWEEN 1 AND 24),
 description TEXT NOT NULL, length_cm INTEGER NOT NULL, width_cm INTEGER NOT NULL,
 height_cm INTEGER NOT NULL, weight_kg INTEGER NOT NULL CHECK(weight_kg>0),
 status TEXT NOT NULL DEFAULT 'pending' CHECK(status IN ('pending','confirmed','released')),
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS atlas_container_one_active_booking ON atlas_container_bookings(shipment_id,customer_id) WHERE status IN ('pending','confirmed');
CREATE INDEX IF NOT EXISTS atlas_container_booking_customer ON atlas_container_bookings(customer_id,shipment_id);
CREATE TABLE IF NOT EXISTS atlas_container_notices (
 customer_id TEXT NOT NULL, event_id TEXT NOT NULL, shipment_id TEXT NOT NULL,
 state TEXT NOT NULL, occurred_at TEXT NOT NULL, read_at TEXT,
 PRIMARY KEY(customer_id,event_id)
);
CREATE INDEX IF NOT EXISTS atlas_container_notice_recent ON atlas_container_notices(customer_id,occurred_at DESC);
-- Every insert is one database statement: validation, occupation and notification
-- occur in the same SQLite transaction. A racer cannot read then overwrite a taken cell.
CREATE TRIGGER IF NOT EXISTS atlas_container_claim_guard BEFORE INSERT ON atlas_container_bookings
BEGIN
 SELECT CASE WHEN NOT EXISTS (SELECT 1 FROM atlas_container_shipments s WHERE s.id=NEW.shipment_id AND s.status='open' AND s.departure>strftime('%Y-%m-%d','now','-5 hours')) THEN RAISE(ABORT,'booking_closed') END;
 SELECT CASE WHEN NEW.status<>'pending' OR json_array_length(NEW.cells)<>NEW.cell_count OR (SELECT count(DISTINCT value) FROM json_each(NEW.cells))<>NEW.cell_count THEN RAISE(ABORT,'invalid_cells') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM atlas_container_bookings b WHERE b.shipment_id=NEW.shipment_id AND b.customer_id=NEW.customer_id AND b.status IN ('pending','confirmed')) THEN RAISE(ABORT,'existing_booking') END;
 SELECT CASE WHEN (SELECT count(*) FROM atlas_container_slots sl WHERE sl.shipment_id=NEW.shipment_id AND sl.cell IN (SELECT value FROM json_each(NEW.cells)) AND sl.booking_id IS NULL AND (sl.zone='standard' OR (sl.zone='plus' AND EXISTS(SELECT 1 FROM atlas_customers c WHERE c.id=NEW.customer_id AND c.membership_active=1))))<>NEW.cell_count THEN RAISE(ABORT,'space_unavailable') END;
 SELECT CASE WHEN NEW.weight_kg+(SELECT COALESCE(sum(weight_kg),0) FROM atlas_container_bookings b WHERE b.shipment_id=NEW.shipment_id AND b.status IN ('pending','confirmed'))>(SELECT payload_kg FROM atlas_container_shipments WHERE id=NEW.shipment_id) THEN RAISE(ABORT,'weight_unavailable') END;
END;
CREATE TRIGGER IF NOT EXISTS atlas_container_claim_apply AFTER INSERT ON atlas_container_bookings
BEGIN
 UPDATE atlas_container_slots SET booking_id=NEW.id WHERE shipment_id=NEW.shipment_id AND cell IN (SELECT value FROM json_each(NEW.cells));
 INSERT INTO atlas_container_notices(customer_id,event_id,shipment_id,state,occurred_at)
 VALUES(NEW.customer_id,'container:'||NEW.id||':pending',NEW.shipment_id,'container_pending',NEW.created_at);
END;
CREATE TRIGGER IF NOT EXISTS atlas_container_slot_zone_guard BEFORE UPDATE OF zone ON atlas_container_slots
WHEN OLD.zone<>NEW.zone
BEGIN
 SELECT CASE WHEN OLD.booking_id IS NOT NULL THEN RAISE(ABORT,'space_unavailable') END;
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM atlas_container_shipments WHERE id=OLD.shipment_id AND status IN ('draft','open','closed')) THEN RAISE(ABORT,'booking_closed') END;
END;
CREATE TRIGGER IF NOT EXISTS atlas_container_booking_guard BEFORE UPDATE OF status ON atlas_container_bookings WHEN OLD.status<>NEW.status
BEGIN
 SELECT CASE WHEN NOT ((OLD.status='pending' AND NEW.status IN ('confirmed','released')) OR (OLD.status='confirmed' AND NEW.status='released')) THEN RAISE(ABORT,'invalid_transition') END;
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM atlas_container_shipments WHERE id=OLD.shipment_id AND status IN ('open','closed')) THEN RAISE(ABORT,'booking_closed') END;
END;
CREATE TRIGGER IF NOT EXISTS atlas_container_booking_notice AFTER UPDATE OF status ON atlas_container_bookings WHEN OLD.status<>NEW.status
BEGIN
 UPDATE atlas_container_slots SET booking_id=NULL WHERE booking_id=NEW.id AND NEW.status='released';
 INSERT OR IGNORE INTO atlas_container_notices(customer_id,event_id,shipment_id,state,occurred_at)
 VALUES(NEW.customer_id,'container:'||NEW.id||':'||NEW.status,NEW.shipment_id,'container_'||NEW.status,NEW.updated_at);
END;
CREATE TRIGGER IF NOT EXISTS atlas_container_shipment_guard BEFORE UPDATE OF status ON atlas_container_shipments WHEN OLD.status<>NEW.status
BEGIN
 SELECT CASE WHEN NOT ((OLD.status='draft' AND NEW.status IN ('open','canceled')) OR (OLD.status='open' AND NEW.status IN ('closed','canceled')) OR (OLD.status='closed' AND NEW.status IN ('open','departed','canceled')) OR (OLD.status='departed' AND NEW.status='arrived')) THEN RAISE(ABORT,'invalid_transition') END;
 SELECT CASE WHEN NEW.status='open' AND (NEW.departure<=strftime('%Y-%m-%d','now','-5 hours') OR NOT EXISTS(SELECT 1 FROM atlas_container_slots WHERE shipment_id=NEW.id AND zone<>'blocked')) THEN RAISE(ABORT,'invalid_schedule') END;
 SELECT CASE WHEN NEW.status='departed' AND EXISTS(SELECT 1 FROM atlas_container_bookings WHERE shipment_id=NEW.id AND status='pending') THEN RAISE(ABORT,'pending_bookings') END;
 SELECT CASE WHEN NEW.status='canceled' AND EXISTS(SELECT 1 FROM atlas_container_bookings WHERE shipment_id=NEW.id AND status IN ('pending','confirmed')) THEN RAISE(ABORT,'active_bookings') END;
END;
CREATE TRIGGER IF NOT EXISTS atlas_container_shipment_notice AFTER UPDATE OF status ON atlas_container_shipments
WHEN OLD.status<>NEW.status AND NEW.status IN ('closed','departed','arrived')
BEGIN
 INSERT OR IGNORE INTO atlas_container_notices(customer_id,event_id,shipment_id,state,occurred_at)
 SELECT customer_id,'container:'||NEW.id||':'||NEW.status||':'||lower(hex(randomblob(5))),NEW.id,'container_'||NEW.status,NEW.updated_at
 FROM atlas_container_bookings WHERE shipment_id=NEW.id AND status IN ('pending','confirmed');
END;

-- 0.26: immutable quote revisions, simulated payment and audit history.
-- Existing holds and confirmed legacy bookings remain intact.
CREATE TABLE IF NOT EXISTS atlas_container_quotes (
 id TEXT PRIMARY KEY, booking_id TEXT NOT NULL REFERENCES atlas_container_bookings(id),
 currency TEXT NOT NULL CHECK(currency IN ('COP','USD')),
 freight_minor INTEGER NOT NULL CHECK(freight_minor BETWEEN 1 AND 1000000000),
 handling_minor INTEGER NOT NULL CHECK(handling_minor BETWEEN 0 AND 1000000000),
 discount_minor INTEGER NOT NULL CHECK(discount_minor>=0 AND discount_minor<freight_minor+handling_minor),
 total_minor INTEGER NOT NULL CHECK(total_minor=freight_minor+handling_minor-discount_minor AND total_minor>0),
 terms TEXT NOT NULL, valid_until TEXT NOT NULL, issued_at TEXT NOT NULL, updated_at TEXT NOT NULL,
 status TEXT NOT NULL DEFAULT 'offered' CHECK(status IN ('offered','accepted','declined','payment_submitted','verified','superseded','void')),
 accepted_at TEXT, test_reference TEXT, payment_submitted_at TEXT, verified_at TEXT, review_note TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS atlas_container_quote_active ON atlas_container_quotes(booking_id) WHERE status IN ('offered','accepted','payment_submitted','verified');
CREATE INDEX IF NOT EXISTS atlas_container_quote_booking ON atlas_container_quotes(booking_id);
CREATE TABLE IF NOT EXISTS atlas_container_quote_events (
 event_id TEXT PRIMARY KEY, quote_id TEXT NOT NULL, booking_id TEXT NOT NULL,
 previous_status TEXT, status TEXT NOT NULL, occurred_at TEXT NOT NULL, test_reference TEXT, note TEXT
);
CREATE INDEX IF NOT EXISTS atlas_container_quote_events_booking ON atlas_container_quote_events(booking_id,occurred_at);
CREATE TRIGGER IF NOT EXISTS atlas_container_quote_insert_guard BEFORE INSERT ON atlas_container_quotes BEGIN
 SELECT CASE WHEN NEW.status<>'offered' OR NOT EXISTS(SELECT 1 FROM atlas_container_bookings b JOIN atlas_container_shipments s ON s.id=b.shipment_id WHERE b.id=NEW.booking_id AND b.status='pending' AND s.status IN ('open','closed') AND s.departure>strftime('%Y-%m-%d','now','-5 hours') AND NEW.valid_until>=strftime('%Y-%m-%d','now','-5 hours') AND NEW.valid_until<s.departure) THEN RAISE(ABORT,'quote_invalid_schedule') END;
END;
CREATE TRIGGER IF NOT EXISTS atlas_container_quote_immutable BEFORE UPDATE ON atlas_container_quotes
WHEN OLD.id<>NEW.id OR OLD.booking_id<>NEW.booking_id OR OLD.currency<>NEW.currency OR OLD.freight_minor<>NEW.freight_minor OR OLD.handling_minor<>NEW.handling_minor OR OLD.discount_minor<>NEW.discount_minor OR OLD.total_minor<>NEW.total_minor OR OLD.terms<>NEW.terms OR OLD.valid_until<>NEW.valid_until OR OLD.issued_at<>NEW.issued_at
BEGIN SELECT RAISE(ABORT,'quote_immutable'); END;
CREATE TRIGGER IF NOT EXISTS atlas_container_quote_transition BEFORE UPDATE OF status ON atlas_container_quotes WHEN OLD.status<>NEW.status
BEGIN
 SELECT CASE WHEN NOT (
 (OLD.status='offered' AND NEW.status IN ('accepted','declined','superseded','void')) OR
 (OLD.status='accepted' AND NEW.status IN ('payment_submitted','void')) OR
 (OLD.status='payment_submitted' AND NEW.status IN ('accepted','verified','void'))
 ) THEN RAISE(ABORT,'quote_invalid_transition') END;
 SELECT CASE WHEN NEW.status<>'void' AND NOT EXISTS(SELECT 1 FROM atlas_container_bookings b JOIN atlas_container_shipments s ON s.id=b.shipment_id WHERE b.id=OLD.booking_id AND b.status='pending' AND s.status IN ('open','closed') AND s.departure>strftime('%Y-%m-%d','now','-5 hours')) THEN RAISE(ABORT,'quote_invalid_schedule') END;
 SELECT CASE WHEN NEW.status='accepted' AND OLD.status='offered' AND (OLD.valid_until<strftime('%Y-%m-%d','now','-5 hours') OR NEW.accepted_at IS NULL) THEN RAISE(ABORT,'quote_expired') END;
 SELECT CASE WHEN NEW.status='payment_submitted' AND (NEW.test_reference IS NULL OR substr(NEW.test_reference,1,5)<>'TEST-' OR NEW.payment_submitted_at IS NULL) THEN RAISE(ABORT,'quote_invalid_transition') END;
 SELECT CASE WHEN NEW.status='verified' AND (NEW.verified_at IS NULL OR NEW.test_reference IS NULL) THEN RAISE(ABORT,'quote_invalid_transition') END;
END;
CREATE TRIGGER IF NOT EXISTS atlas_container_quote_insert_notice AFTER INSERT ON atlas_container_quotes BEGIN
 INSERT INTO atlas_container_quote_events VALUES('QE-'||lower(hex(randomblob(16))),NEW.id,NEW.booking_id,NULL,NEW.status,NEW.issued_at,NULL,NULL);
 INSERT INTO atlas_container_notices(customer_id,event_id,shipment_id,state,occurred_at)
 SELECT customer_id,'container:'||NEW.id||':offered',shipment_id,'container_quote_offered',NEW.issued_at FROM atlas_container_bookings WHERE id=NEW.booking_id;
END;
CREATE TRIGGER IF NOT EXISTS atlas_container_quote_transition_notice AFTER UPDATE OF status ON atlas_container_quotes WHEN OLD.status<>NEW.status
BEGIN
 INSERT INTO atlas_container_quote_events VALUES('QE-'||lower(hex(randomblob(16))),NEW.id,NEW.booking_id,OLD.status,NEW.status,NEW.updated_at,COALESCE(NEW.test_reference,OLD.test_reference),NEW.review_note);
 INSERT INTO atlas_container_notices(customer_id,event_id,shipment_id,state,occurred_at)
 SELECT customer_id,'container:'||NEW.id||':'||NEW.status||':'||lower(hex(randomblob(5))),shipment_id,
 CASE WHEN OLD.status='payment_submitted' AND NEW.status='accepted' THEN 'container_payment_rejected'
 WHEN NEW.status='payment_submitted' THEN 'container_payment_submitted' WHEN NEW.status='verified' THEN 'container_payment_verified' ELSE 'container_quote_'||NEW.status END,NEW.updated_at
 FROM atlas_container_bookings WHERE id=NEW.booking_id AND NEW.status IN ('accepted','declined','payment_submitted','verified');
 -- Verification is one atomic SQL transaction: quote verification and reservation confirmation.
 UPDATE atlas_container_bookings SET status='confirmed',updated_at=NEW.updated_at WHERE id=NEW.booking_id AND status='pending' AND NEW.status='verified';
END;
CREATE TRIGGER IF NOT EXISTS atlas_container_quote_release AFTER UPDATE OF status ON atlas_container_bookings WHEN NEW.status='released' AND OLD.status<>NEW.status
BEGIN
 UPDATE atlas_container_quotes SET status='void',updated_at=NEW.updated_at WHERE booking_id=NEW.id AND status IN ('offered','accepted','payment_submitted');
END;
CREATE TRIGGER IF NOT EXISTS atlas_container_quote_confirm_guard BEFORE UPDATE OF status ON atlas_container_bookings
WHEN OLD.status='pending' AND NEW.status='confirmed' AND EXISTS(SELECT 1 FROM atlas_container_quotes WHERE booking_id=OLD.id)
BEGIN SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM atlas_container_quotes WHERE booking_id=OLD.id AND status='verified') THEN RAISE(ABORT,'quote_payment_required') END; END;
