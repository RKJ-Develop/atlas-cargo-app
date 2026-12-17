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
