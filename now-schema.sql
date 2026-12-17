-- Atlas NOW — separate island-local inventory. Additive, repeatable migration.
CREATE TABLE IF NOT EXISTS atlas_now_products(
 id TEXT PRIMARY KEY, name_en TEXT NOT NULL, name_es TEXT NOT NULL, brand TEXT NOT NULL DEFAULT '',
 category TEXT NOT NULL CHECK(category IN ('water','pantry','household','personal','other')),
 barcode TEXT UNIQUE COLLATE NOCASE, pack TEXT NOT NULL DEFAULT '', cost_cop INTEGER CHECK(cost_cop BETWEEN 0 AND 100000000),
 price_cop INTEGER CHECK(price_cop BETWEEN 1 AND 100000000), plus_percent INTEGER NOT NULL DEFAULT 0 CHECK(plus_percent BETWEEN 0 AND 50),
 low INTEGER NOT NULL DEFAULT 5 CHECK(low BETWEEN 0 AND 100000), plan_qty INTEGER NOT NULL DEFAULT 0 CHECK(plan_qty BETWEEN 0 AND 100000), photo TEXT, published INTEGER NOT NULL DEFAULT 0 CHECK(published IN (0,1)),
 source TEXT NOT NULL DEFAULT 'manual' CHECK(source IN ('suggestion','manual')), updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ','now')),
 CHECK(published=0 OR (price_cop IS NOT NULL AND cost_cop IS NOT NULL AND length(pack)>0 AND photo IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS atlas_now_photos(id TEXT PRIMARY KEY,mime TEXT NOT NULL,bytes BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS atlas_now_lots(
 id TEXT PRIMARY KEY,product_id TEXT NOT NULL REFERENCES atlas_now_products(id), batch TEXT NOT NULL DEFAULT '',
 bin TEXT NOT NULL DEFAULT '',expires_on TEXT, cost_cop INTEGER NOT NULL CHECK(cost_cop BETWEEN 0 AND 100000000),
 received_qty INTEGER NOT NULL CHECK(received_qty BETWEEN 1 AND 100000),
 on_hand INTEGER NOT NULL CHECK(on_hand BETWEEN 0 AND received_qty), held INTEGER NOT NULL DEFAULT 0 CHECK(held BETWEEN 0 AND on_hand),
 received_at TEXT NOT NULL, received_by TEXT NOT NULL, receipt_ref TEXT NOT NULL UNIQUE
);
CREATE INDEX IF NOT EXISTS atlas_now_lot_product ON atlas_now_lots(product_id,expires_on);
CREATE TABLE IF NOT EXISTS atlas_now_config(
 id INTEGER PRIMARY KEY CHECK(id=1), delivery_enabled INTEGER NOT NULL DEFAULT 0 CHECK(delivery_enabled IN (0,1)),
 delivery_cop INTEGER NOT NULL DEFAULT 0 CHECK(delivery_cop BETWEEN 0 AND 1000000),
 pickup_note TEXT NOT NULL DEFAULT '',updated_at TEXT NOT NULL DEFAULT ''
);
INSERT OR IGNORE INTO atlas_now_config(id) VALUES(1);
CREATE TABLE IF NOT EXISTS atlas_now_orders(
 id TEXT PRIMARY KEY, customer_id TEXT NOT NULL, request_key TEXT NOT NULL, mode TEXT NOT NULL CHECK(mode IN ('pickup','courier')),
 delivery_snapshot TEXT, delivery_cop INTEGER NOT NULL CHECK(delivery_cop BETWEEN 0 AND 1000000),
 merchandise_cop INTEGER NOT NULL CHECK(merchandise_cop>0), total_cop INTEGER NOT NULL CHECK(total_cop=merchandise_cop+delivery_cop),
 plus_test INTEGER NOT NULL CHECK(plus_test IN (0,1)), pickup_code TEXT NOT NULL UNIQUE, pickup_note TEXT NOT NULL DEFAULT '',
 state TEXT NOT NULL DEFAULT 'building' CHECK(state IN ('building','held','fulfilled','released','expired')),
 created_at TEXT NOT NULL, expires_at INTEGER NOT NULL, changed_at TEXT NOT NULL, changed_by TEXT NOT NULL, reason TEXT NOT NULL DEFAULT '',
 UNIQUE(customer_id,request_key)
);
CREATE INDEX IF NOT EXISTS atlas_now_orders_customer ON atlas_now_orders(customer_id,created_at);
CREATE INDEX IF NOT EXISTS atlas_now_orders_hold ON atlas_now_orders(state,expires_at);
CREATE TABLE IF NOT EXISTS atlas_now_lines(
 order_id TEXT NOT NULL REFERENCES atlas_now_orders(id),product_id TEXT NOT NULL REFERENCES atlas_now_products(id),
 name_en TEXT NOT NULL,name_es TEXT NOT NULL,pack TEXT NOT NULL,qty INTEGER NOT NULL CHECK(qty BETWEEN 1 AND 100),
 unit_cop INTEGER NOT NULL CHECK(unit_cop>0), PRIMARY KEY(order_id,product_id)
);
CREATE TABLE IF NOT EXISTS atlas_now_allocations(
 order_id TEXT NOT NULL,product_id TEXT NOT NULL,lot_id TEXT NOT NULL REFERENCES atlas_now_lots(id),qty INTEGER NOT NULL CHECK(qty>0),
 PRIMARY KEY(order_id,lot_id), FOREIGN KEY(order_id,product_id) REFERENCES atlas_now_lines(order_id,product_id)
);
CREATE TABLE IF NOT EXISTS atlas_now_audit(
 id INTEGER PRIMARY KEY AUTOINCREMENT,entity_id TEXT NOT NULL,action TEXT NOT NULL,actor TEXT NOT NULL,at TEXT NOT NULL,note TEXT NOT NULL DEFAULT ''
);
-- A D1 batch transaction either reserves every line or rolls back every hold.
CREATE TRIGGER IF NOT EXISTS atlas_now_order_limit BEFORE INSERT ON atlas_now_orders
BEGIN
 SELECT CASE WHEN (SELECT COUNT(*) FROM atlas_now_orders WHERE customer_id=NEW.customer_id AND state='held' AND expires_at>CAST(unixepoch('now') AS INTEGER)*1000)>=3 THEN RAISE(ABORT,'now_hold_limit') END;
 SELECT CASE WHEN NEW.mode='courier' AND NOT EXISTS(SELECT 1 FROM atlas_now_config WHERE id=1 AND delivery_enabled=1 AND delivery_cop=NEW.delivery_cop) THEN RAISE(ABORT,'now_delivery_changed') END;
END;
CREATE TRIGGER IF NOT EXISTS atlas_now_line_check BEFORE INSERT ON atlas_now_lines
BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM atlas_now_products p JOIN atlas_now_orders o ON o.id=NEW.order_id WHERE p.id=NEW.product_id AND o.state='building' AND p.published=1 AND NEW.unit_cop=CASE WHEN o.plus_test=1 THEN MAX(1,p.price_cop-(p.price_cop*p.plus_percent/100)) ELSE p.price_cop END AND NEW.pack=p.pack AND NEW.name_en=p.name_en AND NEW.name_es=p.name_es) THEN RAISE(ABORT,'now_price_changed') END;
END;
CREATE TRIGGER IF NOT EXISTS atlas_now_allocate BEFORE INSERT ON atlas_now_allocations
BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM atlas_now_lots l JOIN atlas_now_orders o ON o.id=NEW.order_id JOIN atlas_now_lines n ON n.order_id=o.id AND n.product_id=NEW.product_id WHERE l.id=NEW.lot_id AND l.product_id=NEW.product_id AND o.state='building' AND l.on_hand-l.held>=NEW.qty AND (l.expires_on IS NULL OR l.expires_on>date('now','-5 hours')) AND COALESCE((SELECT SUM(a.qty) FROM atlas_now_allocations a WHERE a.order_id=NEW.order_id AND a.product_id=NEW.product_id),0)+NEW.qty<=n.qty) THEN RAISE(ABORT,'now_stock_changed') END;
 UPDATE atlas_now_lots SET held=held+NEW.qty WHERE id=NEW.lot_id;
END;
CREATE TRIGGER IF NOT EXISTS atlas_now_order_transition BEFORE UPDATE OF state ON atlas_now_orders
WHEN NEW.state<>OLD.state
BEGIN
 SELECT CASE WHEN NOT ((OLD.state='building' AND NEW.state='held') OR (OLD.state='held' AND NEW.state IN ('released','fulfilled','expired'))) THEN RAISE(ABORT,'now_invalid_transition') END;
 SELECT CASE WHEN NEW.state='held' AND (NOT EXISTS(SELECT 1 FROM atlas_now_lines WHERE order_id=NEW.id) OR EXISTS(SELECT 1 FROM atlas_now_lines n WHERE n.order_id=NEW.id AND n.qty<>COALESCE((SELECT SUM(a.qty) FROM atlas_now_allocations a WHERE a.order_id=n.order_id AND a.product_id=n.product_id),0)) OR NEW.merchandise_cop<>(SELECT SUM(qty*unit_cop) FROM atlas_now_lines WHERE order_id=NEW.id)) THEN RAISE(ABORT,'now_incomplete') END;
 SELECT CASE WHEN NEW.state='fulfilled' AND (OLD.expires_at<=CAST(unixepoch('now') AS INTEGER)*1000 OR EXISTS(SELECT 1 FROM atlas_now_allocations a JOIN atlas_now_lots l ON l.id=a.lot_id WHERE a.order_id=NEW.id AND l.expires_on IS NOT NULL AND l.expires_on<=date('now','-5 hours'))) THEN RAISE(ABORT,'now_expired') END;
 UPDATE atlas_now_lots SET on_hand=on_hand-CASE WHEN NEW.state='fulfilled' THEN (SELECT qty FROM atlas_now_allocations a WHERE a.order_id=NEW.id AND a.lot_id=atlas_now_lots.id) ELSE 0 END,held=held-(SELECT qty FROM atlas_now_allocations a WHERE a.order_id=NEW.id AND a.lot_id=atlas_now_lots.id) WHERE NEW.state IN ('fulfilled','released','expired') AND id IN (SELECT lot_id FROM atlas_now_allocations WHERE order_id=NEW.id);
END;
CREATE TRIGGER IF NOT EXISTS atlas_now_order_audit AFTER UPDATE OF state ON atlas_now_orders
WHEN NEW.state<>OLD.state
BEGIN INSERT INTO atlas_now_audit(entity_id,action,actor,at,note) VALUES(NEW.id,NEW.state,NEW.changed_by,NEW.changed_at,NEW.reason); END;
CREATE TRIGGER IF NOT EXISTS atlas_now_lot_audit AFTER INSERT ON atlas_now_lots
BEGIN INSERT INTO atlas_now_audit(entity_id,action,actor,at,note) VALUES(NEW.product_id,'received',NEW.received_by,NEW.received_at,NEW.id||' · '||NEW.received_qty||' · '||NEW.receipt_ref); END;
-- Suggestions are NOT inventory. No fabricated pack, UPC, cost, photo, price, or quantity.
INSERT OR IGNORE INTO atlas_now_products(id,brand,name_en,name_es,category,source,plan_qty) VALUES
('water-kirkland','Kirkland Signature','Bottled drinking water','Agua potable embotellada','water','suggestion',24),
('water-kirkland-sparkling','Kirkland Signature','Sparkling water','Agua con gas','water','suggestion',10),
('water-aquafina','Aquafina','Bottled drinking water','Agua potable embotellada','water','suggestion',10),
('water-dasani','Dasani','Bottled drinking water','Agua potable embotellada','water','suggestion',10),
('water-lifewtr','LIFEWTR','Bottled drinking water','Agua potable embotellada','water','suggestion',10),
('water-poland','Poland Spring','Spring water','Agua de manantial','water','suggestion',10),
('water-ice','Sparkling Ice','Flavored sparkling water','Agua con gas saborizada','water','suggestion',10),
('pantry-kirkland-rice','Kirkland Signature','Rice','Arroz','pantry','suggestion',6),
('pantry-kirkland-coffee','Kirkland Signature','Coffee','Café','pantry','suggestion',6),
('pantry-folgers','Folgers','Ground coffee','Café molido','pantry','suggestion',6),
('pantry-quaker','Quaker','Oats','Avena','pantry','suggestion',6),
('pantry-cheerios','Cheerios','Breakfast cereal','Cereal para desayuno','pantry','suggestion',6),
('pantry-skippy','Skippy','Peanut butter','Mantequilla de maní','pantry','suggestion',6),
('pantry-jif','Jif','Peanut butter','Mantequilla de maní','pantry','suggestion',6),
('pantry-heinz','Heinz','Tomato ketchup','Salsa de tomate','pantry','suggestion',6),
('pantry-hellmanns','Hellmann’s','Mayonnaise','Mayonesa','pantry','suggestion',6),
('pantry-barilla','Barilla','Dry pasta','Pasta seca','pantry','suggestion',6),
('pantry-ritz','Ritz','Crackers','Galletas saladas','pantry','suggestion',6),
('pantry-oreo','Oreo','Cookies','Galletas','pantry','suggestion',6),
('pantry-starkist','StarKist','Canned tuna','Atún en lata','pantry','suggestion',6),
('pantry-delmonte','Del Monte','Canned vegetables','Verduras en conserva','pantry','suggestion',6),
('pantry-gatorade','Gatorade','Sports drink','Bebida deportiva','pantry','suggestion',6),
('pantry-koolaid','Kool-Aid','Drink mix','Mezcla para bebidas','pantry','suggestion',6),
('house-kirkland-paper','Kirkland Signature','Paper towels','Toallas de papel','household','suggestion',8),
('house-kirkland-tissue','Kirkland Signature','Bath tissue','Papel higiénico','household','suggestion',8),
('house-bounty','Bounty','Paper towels','Toallas de papel','household','suggestion',8),
('house-charmin','Charmin','Bath tissue','Papel higiénico','household','suggestion',8),
('house-scott','Scott','Bath tissue','Papel higiénico','household','suggestion',8),
('house-glad','Glad','Trash bags','Bolsas de basura','household','suggestion',8),
('house-ziploc','Ziploc','Food storage bags','Bolsas para alimentos','household','suggestion',8),
('house-reynolds','Reynolds Wrap','Aluminum foil','Papel aluminio','household','suggestion',8),
('house-tide','Tide','Laundry detergent','Detergente para ropa','household','suggestion',8),
('house-gain','Gain','Laundry detergent','Detergente para ropa','household','suggestion',8),
('house-dawn','Dawn','Dishwashing liquid','Jabón para platos','household','suggestion',8),
('house-finish','Finish','Dishwasher detergent','Detergente para lavavajillas','household','suggestion',8),
('personal-crest','Crest','Toothpaste','Crema dental','personal','suggestion',6),
('personal-colgate','Colgate','Toothpaste','Crema dental','personal','suggestion',6),
('personal-oralb','Oral-B','Manual toothbrushes','Cepillos dentales manuales','personal','suggestion',6),
('personal-dove','Dove','Bar soap','Jabón en barra','personal','suggestion',6),
('personal-olay','Olay','Body wash','Gel de ducha','personal','suggestion',6),
('personal-headshoulders','Head & Shoulders','Shampoo','Champú','personal','suggestion',6),
('personal-pantene','Pantene','Shampoo','Champú','personal','suggestion',6),
('personal-kleenex','Kleenex','Facial tissues','Pañuelos faciales','personal','suggestion',6),
('personal-huggies','Huggies','Diapers (confirm size)','Pañales (confirmar talla)','personal','suggestion',6),
('personal-pampers','Pampers','Diapers (confirm size)','Pañales (confirmar talla)','personal','suggestion',6),
('personal-kirkland-wipes','Kirkland Signature','Baby wipes','Toallitas húmedas para bebé','personal','suggestion',6),
('personal-vaseline','Vaseline','Body lotion','Loción corporal','personal','suggestion',6);
CREATE TABLE IF NOT EXISTS atlas_now_adjustments(
 id TEXT PRIMARY KEY,lot_id TEXT NOT NULL REFERENCES atlas_now_lots(id),qty INTEGER NOT NULL CHECK(qty>0),
 reason TEXT NOT NULL,actor TEXT NOT NULL,at TEXT NOT NULL
);
CREATE TRIGGER IF NOT EXISTS atlas_now_adjustment_check BEFORE INSERT ON atlas_now_adjustments
BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM atlas_now_lots WHERE id=NEW.lot_id AND on_hand-held>=NEW.qty) THEN RAISE(ABORT,'now_stock_changed') END;
 UPDATE atlas_now_lots SET on_hand=on_hand-NEW.qty WHERE id=NEW.lot_id;
END;
CREATE TRIGGER IF NOT EXISTS atlas_now_adjustment_audit AFTER INSERT ON atlas_now_adjustments
BEGIN INSERT INTO atlas_now_audit(entity_id,action,actor,at,note) VALUES(NEW.lot_id,'stock_removed',NEW.actor,NEW.at,NEW.qty||' · '||NEW.reason); END;
