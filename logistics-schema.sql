-- Alpha 0.27 additive warehouse/cargo ledger. Freight bookings and market
-- orders remain the financial/business records. Cargo codes are opaque.
CREATE TABLE IF NOT EXISTS atlas_cargo_units (
 id TEXT PRIMARY KEY, code TEXT NOT NULL UNIQUE, source_kind TEXT NOT NULL CHECK(source_kind IN ('freight','market')),
 source_id TEXT NOT NULL, shipment_id TEXT, customer_id TEXT NOT NULL,
 piece_no INTEGER NOT NULL CHECK(piece_no BETWEEN 1 AND 100),
 description TEXT NOT NULL, delivery_mode TEXT NOT NULL CHECK(delivery_mode IN ('pickup','courier')),
 state TEXT NOT NULL DEFAULT 'expected' CHECK(state IN ('expected','origin_received','loaded','in_transit','hub_received','inspected','ready_pickup','courier_assigned','out_for_delivery','delivered','void')),
 weight_g INTEGER CHECK(weight_g IS NULL OR weight_g BETWEEN 1 AND 40000000),
 condition TEXT CHECK(condition IS NULL OR condition IN ('good','damaged','unknown')),
 hold INTEGER NOT NULL DEFAULT 0 CHECK(hold IN (0,1)),
 hold_reason TEXT, courier_ref TEXT, dispatch_note TEXT, proof_ref TEXT, last_note TEXT,
 created_at TEXT NOT NULL, updated_at TEXT NOT NULL, version INTEGER NOT NULL DEFAULT 1,
 UNIQUE(source_kind,source_id,piece_no)
);
CREATE INDEX IF NOT EXISTS atlas_cargo_source ON atlas_cargo_units(source_kind,source_id);
CREATE INDEX IF NOT EXISTS atlas_cargo_shipment ON atlas_cargo_units(shipment_id,state);
CREATE INDEX IF NOT EXISTS atlas_cargo_customer ON atlas_cargo_units(customer_id,updated_at);
CREATE TABLE IF NOT EXISTS atlas_cargo_events (
 id TEXT PRIMARY KEY, unit_id TEXT NOT NULL, customer_id TEXT NOT NULL, state TEXT NOT NULL,
 hold INTEGER NOT NULL, occurred_at TEXT NOT NULL, note TEXT, weight_g INTEGER, condition TEXT, read_at TEXT
);
CREATE INDEX IF NOT EXISTS atlas_cargo_event_unit ON atlas_cargo_events(unit_id,occurred_at);
CREATE INDEX IF NOT EXISTS atlas_cargo_event_customer ON atlas_cargo_events(customer_id,occurred_at);
CREATE TRIGGER IF NOT EXISTS atlas_cargo_insert_guard BEFORE INSERT ON atlas_cargo_units BEGIN
 SELECT CASE WHEN NEW.state<>'expected' OR NEW.hold<>0 OR NEW.weight_g IS NOT NULL OR NEW.condition IS NOT NULL THEN RAISE(ABORT,'cargo_invalid_transition') END;
 SELECT CASE WHEN NEW.source_kind='freight' AND NOT EXISTS(SELECT 1 FROM atlas_container_bookings b JOIN atlas_container_shipments s ON s.id=b.shipment_id WHERE b.id=NEW.source_id AND b.customer_id=NEW.customer_id AND b.shipment_id=NEW.shipment_id AND b.status='confirmed' AND s.status IN ('open','closed')) THEN RAISE(ABORT,'cargo_source_unavailable') END;
 SELECT CASE WHEN NEW.source_kind='market' AND (NEW.shipment_id IS NOT NULL OR NOT EXISTS(SELECT 1 FROM market_orders o JOIN atlas_account_orders a ON a.order_id=o.id WHERE o.id=NEW.source_id AND a.customer_id=NEW.customer_id AND o.fulfillment='san_andres_hub' AND o.delivery_mode=NEW.delivery_mode AND o.status IN ('purchased','shipped_direct','in_transit','hub_received','inspected'))) THEN RAISE(ABORT,'cargo_source_unavailable') END;
END;
CREATE TRIGGER IF NOT EXISTS atlas_cargo_insert_event AFTER INSERT ON atlas_cargo_units BEGIN
 INSERT INTO atlas_cargo_events VALUES('cargo:'||lower(hex(randomblob(16))),NEW.id,NEW.customer_id,NEW.state,NEW.hold,NEW.created_at,NULL,NULL,NULL,NULL);
END;
CREATE TRIGGER IF NOT EXISTS atlas_cargo_identity_guard BEFORE UPDATE ON atlas_cargo_units
WHEN OLD.id<>NEW.id OR OLD.code<>NEW.code OR OLD.source_kind<>NEW.source_kind OR OLD.source_id<>NEW.source_id OR OLD.customer_id<>NEW.customer_id OR OLD.shipment_id IS NOT NEW.shipment_id OR OLD.piece_no<>NEW.piece_no OR OLD.delivery_mode<>NEW.delivery_mode
BEGIN SELECT RAISE(ABORT,'cargo_identity_locked'); END;
CREATE TRIGGER IF NOT EXISTS atlas_cargo_transition_guard BEFORE UPDATE OF state ON atlas_cargo_units WHEN OLD.state<>NEW.state BEGIN
 SELECT CASE WHEN OLD.hold=1 AND NEW.state<>'void' THEN RAISE(ABORT,'cargo_on_hold') END;
 SELECT CASE WHEN NOT (
  (OLD.state='expected' AND ((OLD.source_kind='freight' AND NEW.state='origin_received') OR (OLD.source_kind='market' AND NEW.state='hub_received') OR NEW.state='void')) OR
  (OLD.state='origin_received' AND NEW.state='loaded' AND OLD.source_kind='freight') OR
  (OLD.state='loaded' AND NEW.state='in_transit' AND OLD.source_kind='freight') OR
  (OLD.state='in_transit' AND NEW.state='hub_received' AND OLD.source_kind='freight') OR
  (OLD.state='hub_received' AND NEW.state='inspected') OR
  (OLD.state='inspected' AND ((NEW.state='ready_pickup' AND OLD.delivery_mode='pickup') OR (NEW.state='courier_assigned' AND OLD.delivery_mode='courier'))) OR
  (OLD.state='courier_assigned' AND NEW.state='out_for_delivery') OR
  (OLD.state IN ('out_for_delivery','ready_pickup') AND NEW.state='delivered')
 ) THEN RAISE(ABORT,'cargo_invalid_transition') END;
 SELECT CASE WHEN NEW.state IN ('origin_received','hub_received') AND (NEW.weight_g IS NULL OR NEW.condition IS NULL OR (NEW.condition<>'good' AND NEW.hold<>1)) THEN RAISE(ABORT,'cargo_receipt_required') END;
 SELECT CASE WHEN NEW.state IN ('origin_received','loaded') AND OLD.source_kind='freight' AND NOT EXISTS(SELECT 1 FROM atlas_container_shipments s JOIN atlas_container_bookings b ON b.shipment_id=s.id WHERE s.id=OLD.shipment_id AND b.id=OLD.source_id AND b.status='confirmed' AND s.status IN ('open','closed')) THEN RAISE(ABORT,'cargo_source_unavailable') END;
 SELECT CASE WHEN NEW.state='loaded' AND (SELECT COALESCE(sum(weight_g),0) FROM atlas_cargo_units WHERE source_kind='freight' AND source_id=OLD.source_id AND state<>'void')>(SELECT weight_kg*1000 FROM atlas_container_bookings WHERE id=OLD.source_id) THEN RAISE(ABORT,'cargo_overweight') END;
 SELECT CASE WHEN NEW.state='in_transit' AND NOT EXISTS(SELECT 1 FROM atlas_container_shipments WHERE id=OLD.shipment_id AND status='departed') THEN RAISE(ABORT,'cargo_ship_not_departed') END;
 SELECT CASE WHEN NEW.state='hub_received' AND OLD.source_kind='freight' AND NOT EXISTS(SELECT 1 FROM atlas_container_shipments WHERE id=OLD.shipment_id AND status='arrived') THEN RAISE(ABORT,'cargo_ship_not_arrived') END;
 SELECT CASE WHEN NEW.state='courier_assigned' AND (NEW.courier_ref IS NULL OR NEW.dispatch_note IS NULL) THEN RAISE(ABORT,'cargo_dispatch_required') END;
 SELECT CASE WHEN NEW.state='delivered' AND NEW.proof_ref IS NULL THEN RAISE(ABORT,'cargo_proof_required') END;
END;
CREATE TRIGGER IF NOT EXISTS atlas_cargo_event AFTER UPDATE OF state,hold,weight_g ON atlas_cargo_units WHEN OLD.state<>NEW.state OR OLD.hold<>NEW.hold OR OLD.weight_g IS NOT NEW.weight_g BEGIN
 INSERT INTO atlas_cargo_events VALUES('cargo:'||lower(hex(randomblob(16))),NEW.id,NEW.customer_id,NEW.state,NEW.hold,NEW.updated_at,NEW.last_note,NEW.weight_g,NEW.condition,NULL);
END;
-- If the ledger is used for a sailing, no confirmed booking may be
-- silently omitted and every registered piece must be loaded before departure.
CREATE TRIGGER IF NOT EXISTS atlas_cargo_container_depart_guard BEFORE UPDATE OF status ON atlas_container_shipments WHEN OLD.status<>NEW.status AND NEW.status='departed' BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM atlas_cargo_units u WHERE u.shipment_id=NEW.id AND u.state<>'void') AND (
 EXISTS(SELECT 1 FROM atlas_cargo_units u WHERE u.shipment_id=NEW.id AND u.state<>'void' AND (u.state<>'loaded' OR u.hold=1)) OR
 EXISTS(SELECT 1 FROM atlas_container_bookings b WHERE b.shipment_id=NEW.id AND b.status='confirmed' AND NOT EXISTS(SELECT 1 FROM atlas_cargo_units u WHERE u.source_kind='freight' AND u.source_id=b.id AND u.state<>'void')) OR
 EXISTS(SELECT 1 FROM atlas_container_bookings b WHERE b.shipment_id=NEW.id AND b.status='confirmed' AND (SELECT COALESCE(sum(weight_g),0) FROM atlas_cargo_units u WHERE u.source_kind='freight' AND u.source_id=b.id AND u.state<>'void')>b.weight_kg*1000)
 ) THEN RAISE(ABORT,'cargo_manifest_incomplete') END;
END;
CREATE TRIGGER IF NOT EXISTS atlas_cargo_container_depart AFTER UPDATE OF status ON atlas_container_shipments WHEN OLD.status<>NEW.status AND NEW.status='departed' BEGIN
 UPDATE atlas_cargo_units SET state='in_transit',version=version+1,updated_at=NEW.updated_at,last_note='Container departure recorded' WHERE shipment_id=NEW.id AND state='loaded';
END;
CREATE TRIGGER IF NOT EXISTS atlas_cargo_release_guard BEFORE UPDATE OF status ON atlas_container_bookings WHEN OLD.status<>NEW.status AND NEW.status='released' BEGIN
 SELECT CASE WHEN EXISTS(SELECT 1 FROM atlas_cargo_units WHERE source_kind='freight' AND source_id=NEW.id AND state NOT IN ('expected','void')) THEN RAISE(ABORT,'cargo_already_received') END;
END;
CREATE TRIGGER IF NOT EXISTS atlas_cargo_release AFTER UPDATE OF status ON atlas_container_bookings WHEN OLD.status<>NEW.status AND NEW.status='released' BEGIN
 UPDATE atlas_cargo_units SET state='void',hold=0,hold_reason=NULL,version=version+1,updated_at=NEW.updated_at,last_note='Reservation released' WHERE source_kind='freight' AND source_id=NEW.id AND state='expected';
END;
