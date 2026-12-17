-- Internal cash reconciliation ledger; distinct from all simulated checkout states.
CREATE TABLE IF NOT EXISTS atlas_finance_charges (
 id TEXT PRIMARY KEY, mode TEXT NOT NULL CHECK(mode IN ('test','actual')),
 source_kind TEXT NOT NULL CHECK(source_kind IN ('market','freight','plus','other')),
 source_ref TEXT NOT NULL, source_snapshot TEXT, label TEXT NOT NULL, shipment_id TEXT,
 currency TEXT NOT NULL CHECK(currency IN ('USD','COP')),
 amount_minor INTEGER NOT NULL CHECK(amount_minor BETWEEN 1 AND 100000000000),
 due_on TEXT NOT NULL, reference TEXT NOT NULL, note TEXT NOT NULL,
 state TEXT NOT NULL DEFAULT 'open' CHECK(state IN ('open','void')),
 created_at TEXT NOT NULL, created_by TEXT NOT NULL, created_name TEXT NOT NULL,
 void_at TEXT, void_by TEXT, void_name TEXT, void_reason TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS atlas_finance_charge_active ON atlas_finance_charges(mode,source_kind,source_ref) WHERE state='open';
CREATE INDEX IF NOT EXISTS atlas_finance_charge_mode ON atlas_finance_charges(mode,currency,due_on);
CREATE TABLE IF NOT EXISTS atlas_finance_credits (
 id TEXT PRIMARY KEY, charge_id TEXT NOT NULL REFERENCES atlas_finance_charges(id), amount_minor INTEGER NOT NULL CHECK(amount_minor BETWEEN 1 AND 100000000000),
 ref TEXT NOT NULL, reason TEXT NOT NULL, occurred_on TEXT NOT NULL, created_at TEXT NOT NULL,
 actor_id TEXT NOT NULL, actor_name TEXT NOT NULL, actor_role TEXT NOT NULL,
 UNIQUE(charge_id,ref)
);
CREATE TABLE IF NOT EXISTS atlas_finance_entries (
 id TEXT PRIMARY KEY, mode TEXT NOT NULL CHECK(mode IN ('test','actual')),
 kind TEXT NOT NULL CHECK(kind IN ('receipt','refund','expense','recovery')),
 stream TEXT NOT NULL CHECK(stream IN ('market','freight','plus','other','overhead')),
 charge_id TEXT REFERENCES atlas_finance_charges(id), expense_id TEXT REFERENCES atlas_finance_entries(id),
 shipment_id TEXT, currency TEXT NOT NULL CHECK(currency IN ('USD','COP')),
 amount_minor INTEGER NOT NULL CHECK(amount_minor BETWEEN 1 AND 100000000000),
 category TEXT NOT NULL, channel TEXT NOT NULL CHECK(channel IN ('zelle','bank','cash','card','other')),
 account TEXT NOT NULL, reference TEXT NOT NULL, occurred_on TEXT NOT NULL, note TEXT NOT NULL,
 state TEXT NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','matched','rejected','reversed')),
 created_at TEXT NOT NULL, creator_id TEXT NOT NULL, creator_name TEXT NOT NULL, creator_role TEXT NOT NULL,
 changed_at TEXT NOT NULL, actor_id TEXT NOT NULL, actor_name TEXT NOT NULL, actor_role TEXT NOT NULL,
 statement_ref TEXT, matched_at TEXT, review_note TEXT
);
CREATE UNIQUE INDEX IF NOT EXISTS atlas_finance_entry_reference ON atlas_finance_entries(mode,channel,account,reference) WHERE state IN ('pending','matched');
CREATE UNIQUE INDEX IF NOT EXISTS atlas_finance_statement_ref ON atlas_finance_entries(mode,channel,account,statement_ref) WHERE state='matched';
CREATE INDEX IF NOT EXISTS atlas_finance_entries_mode ON atlas_finance_entries(mode,occurred_on,state,currency);
CREATE INDEX IF NOT EXISTS atlas_finance_entries_charge ON atlas_finance_entries(charge_id,state,kind);
CREATE INDEX IF NOT EXISTS atlas_finance_entries_expense ON atlas_finance_entries(expense_id,state);
CREATE INDEX IF NOT EXISTS atlas_finance_entries_container ON atlas_finance_entries(shipment_id,mode,state);
CREATE TABLE IF NOT EXISTS atlas_finance_events (
 id TEXT PRIMARY KEY, mode TEXT NOT NULL, entity TEXT NOT NULL, entity_id TEXT NOT NULL, action TEXT NOT NULL,
 actor_id TEXT NOT NULL, actor_name TEXT NOT NULL, actor_role TEXT NOT NULL,
 occurred_at TEXT NOT NULL, note TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS atlas_finance_event_lookup ON atlas_finance_events(entity,entity_id,occurred_at);
CREATE TRIGGER IF NOT EXISTS atlas_finance_charge_insert AFTER INSERT ON atlas_finance_charges
BEGIN
 INSERT INTO atlas_finance_events VALUES('FE-'||lower(hex(randomblob(16))),NEW.mode,'charge',NEW.id,'created',NEW.created_by,NEW.created_name,CASE WHEN NEW.created_by='owner' THEN 'owner' ELSE 'manager' END,NEW.created_at,NEW.reference);
END;
CREATE TRIGGER IF NOT EXISTS atlas_finance_charge_void_guard BEFORE UPDATE ON atlas_finance_charges
BEGIN
 SELECT CASE WHEN OLD.state<>'open' OR NEW.state<>'void' OR NEW.void_at IS NULL OR NEW.void_by IS NULL OR NEW.void_reason IS NULL
 OR OLD.id<>NEW.id OR OLD.mode<>NEW.mode OR OLD.source_kind<>NEW.source_kind OR OLD.source_ref<>NEW.source_ref OR OLD.source_snapshot IS NOT NEW.source_snapshot OR OLD.shipment_id IS NOT NEW.shipment_id OR OLD.currency<>NEW.currency OR OLD.amount_minor<>NEW.amount_minor OR OLD.label<>NEW.label OR OLD.due_on<>NEW.due_on OR OLD.reference<>NEW.reference OR OLD.note<>NEW.note OR OLD.created_at<>NEW.created_at OR OLD.created_by<>NEW.created_by OR OLD.created_name<>NEW.created_name
 THEN RAISE(ABORT,'finance_charge_immutable') END;
 SELECT CASE WHEN EXISTS(SELECT 1 FROM atlas_finance_entries WHERE charge_id=OLD.id AND state IN ('pending','matched')) OR EXISTS(SELECT 1 FROM atlas_finance_credits WHERE charge_id=OLD.id) THEN RAISE(ABORT,'finance_charge_activity') END;
END;
CREATE TRIGGER IF NOT EXISTS atlas_finance_charge_void_event AFTER UPDATE ON atlas_finance_charges
BEGIN INSERT INTO atlas_finance_events VALUES('FE-'||lower(hex(randomblob(16))),NEW.mode,'charge',NEW.id,'void',NEW.void_by,NEW.void_name,CASE WHEN NEW.void_by='owner' THEN 'owner' ELSE 'manager' END,NEW.void_at,NEW.void_reason); END;
CREATE TRIGGER IF NOT EXISTS atlas_finance_credit_guard BEFORE INSERT ON atlas_finance_credits
BEGIN
 SELECT CASE WHEN NOT EXISTS(SELECT 1 FROM atlas_finance_charges WHERE id=NEW.charge_id AND state='open') THEN RAISE(ABORT,'finance_charge_missing') END;
 SELECT CASE WHEN NEW.amount_minor+COALESCE((SELECT sum(amount_minor) FROM atlas_finance_credits WHERE charge_id=NEW.charge_id),0)>(SELECT amount_minor FROM atlas_finance_charges WHERE id=NEW.charge_id) THEN RAISE(ABORT,'finance_credit_exceeds_charge') END;
END;
CREATE TRIGGER IF NOT EXISTS atlas_finance_credit_event AFTER INSERT ON atlas_finance_credits
BEGIN INSERT INTO atlas_finance_events SELECT 'FE-'||lower(hex(randomblob(16))),c.mode,'charge',c.id,'credit',NEW.actor_id,NEW.actor_name,NEW.actor_role,NEW.created_at,NEW.reason FROM atlas_finance_charges c WHERE c.id=NEW.charge_id; END;
CREATE TRIGGER IF NOT EXISTS atlas_finance_entry_insert_guard BEFORE INSERT ON atlas_finance_entries
BEGIN
 SELECT CASE WHEN NEW.state<>'pending' OR NEW.statement_ref IS NOT NULL OR NEW.matched_at IS NOT NULL THEN RAISE(ABORT,'finance_pending_required') END;
 SELECT CASE WHEN NEW.kind IN ('receipt','refund') AND (NEW.expense_id IS NOT NULL OR NOT EXISTS(SELECT 1 FROM atlas_finance_charges c WHERE c.id=NEW.charge_id AND c.mode=NEW.mode AND c.currency=NEW.currency AND c.state='open' AND c.source_kind=NEW.stream AND c.shipment_id IS NEW.shipment_id)) THEN RAISE(ABORT,'finance_charge_missing') END;
 SELECT CASE WHEN NEW.kind='expense' AND (NEW.expense_id IS NOT NULL OR (NEW.charge_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM atlas_finance_charges c WHERE c.id=NEW.charge_id AND c.mode=NEW.mode AND c.state='open' AND c.source_kind=NEW.stream AND c.shipment_id IS NEW.shipment_id))) THEN RAISE(ABORT,'finance_charge_missing') END;
 SELECT CASE WHEN NEW.kind='recovery' AND NOT EXISTS(SELECT 1 FROM atlas_finance_entries e WHERE e.id=NEW.expense_id AND e.kind='expense' AND e.state='matched' AND e.mode=NEW.mode AND e.currency=NEW.currency AND e.charge_id IS NEW.charge_id AND e.shipment_id IS NEW.shipment_id AND e.stream=NEW.stream AND e.category=NEW.category) THEN RAISE(ABORT,'finance_expense_missing') END;
END;
CREATE TRIGGER IF NOT EXISTS atlas_finance_entry_insert_event AFTER INSERT ON atlas_finance_entries
BEGIN INSERT INTO atlas_finance_events VALUES('FE-'||lower(hex(randomblob(16))),NEW.mode,'entry',NEW.id,'pending',NEW.creator_id,NEW.creator_name,NEW.creator_role,NEW.created_at,NEW.reference); END;
CREATE TRIGGER IF NOT EXISTS atlas_finance_entry_update_guard BEFORE UPDATE ON atlas_finance_entries
BEGIN
 SELECT CASE WHEN NOT ((OLD.state='pending' AND NEW.state IN ('matched','rejected')) OR (OLD.state='matched' AND NEW.state='reversed')) THEN RAISE(ABORT,'finance_bad_transition') END;
 SELECT CASE WHEN OLD.id<>NEW.id OR OLD.mode<>NEW.mode OR OLD.kind<>NEW.kind OR OLD.stream<>NEW.stream OR OLD.charge_id IS NOT NEW.charge_id OR OLD.expense_id IS NOT NEW.expense_id OR OLD.shipment_id IS NOT NEW.shipment_id OR OLD.currency<>NEW.currency OR OLD.amount_minor<>NEW.amount_minor OR OLD.category<>NEW.category OR OLD.channel<>NEW.channel OR OLD.account<>NEW.account OR OLD.reference<>NEW.reference OR OLD.occurred_on<>NEW.occurred_on OR OLD.note<>NEW.note OR OLD.created_at<>NEW.created_at OR OLD.creator_id<>NEW.creator_id OR OLD.creator_name<>NEW.creator_name OR OLD.creator_role<>NEW.creator_role THEN RAISE(ABORT,'finance_entry_immutable') END;
 SELECT CASE WHEN NEW.state='matched' AND (NEW.statement_ref IS NULL OR NEW.matched_at IS NULL OR NEW.review_note IS NULL) THEN RAISE(ABORT,'finance_statement_required') END;
 SELECT CASE WHEN NEW.state IN ('rejected','reversed') AND (NEW.review_note IS NULL OR OLD.statement_ref IS NOT NEW.statement_ref OR OLD.matched_at IS NOT NEW.matched_at) THEN RAISE(ABORT,'finance_review_required') END;
 SELECT CASE WHEN NEW.state='matched' AND NEW.charge_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM atlas_finance_charges c WHERE c.id=NEW.charge_id AND c.state='open') THEN RAISE(ABORT,'finance_charge_missing') END;
 SELECT CASE WHEN NEW.state='matched' AND NEW.kind='refund' AND NEW.amount_minor>COALESCE((SELECT sum(CASE kind WHEN 'receipt' THEN amount_minor WHEN 'refund' THEN -amount_minor ELSE 0 END) FROM atlas_finance_entries WHERE charge_id=NEW.charge_id AND state='matched'),0) THEN RAISE(ABORT,'finance_refund_exceeds_receipts') END;
 SELECT CASE WHEN NEW.state='matched' AND NEW.kind='recovery' AND (NOT EXISTS(SELECT 1 FROM atlas_finance_entries WHERE id=NEW.expense_id AND kind='expense' AND state='matched') OR NEW.amount_minor+COALESCE((SELECT sum(amount_minor) FROM atlas_finance_entries WHERE expense_id=NEW.expense_id AND state='matched'),0)>(SELECT amount_minor FROM atlas_finance_entries WHERE id=NEW.expense_id)) THEN RAISE(ABORT,'finance_recovery_exceeds_expense') END;
 SELECT CASE WHEN NEW.state='reversed' AND OLD.kind='receipt' AND COALESCE((SELECT sum(CASE kind WHEN 'receipt' THEN amount_minor WHEN 'refund' THEN -amount_minor ELSE 0 END) FROM atlas_finance_entries WHERE charge_id=OLD.charge_id AND state='matched' AND id<>OLD.id),0)<0 THEN RAISE(ABORT,'finance_refund_exceeds_receipts') END;
 SELECT CASE WHEN NEW.state='reversed' AND OLD.kind='expense' AND EXISTS(SELECT 1 FROM atlas_finance_entries WHERE expense_id=OLD.id AND state IN ('pending','matched')) THEN RAISE(ABORT,'finance_expense_has_recoveries') END;
END;
CREATE TRIGGER IF NOT EXISTS atlas_finance_entry_event AFTER UPDATE ON atlas_finance_entries
BEGIN INSERT INTO atlas_finance_events VALUES('FE-'||lower(hex(randomblob(16))),NEW.mode,'entry',NEW.id,NEW.state,NEW.actor_id,NEW.actor_name,NEW.actor_role,NEW.changed_at,COALESCE(NEW.review_note,'')); END;
CREATE TRIGGER IF NOT EXISTS atlas_finance_charge_no_delete BEFORE DELETE ON atlas_finance_charges BEGIN SELECT RAISE(ABORT,'finance_no_delete'); END;
CREATE TRIGGER IF NOT EXISTS atlas_finance_entry_no_delete BEFORE DELETE ON atlas_finance_entries BEGIN SELECT RAISE(ABORT,'finance_no_delete'); END;
CREATE TRIGGER IF NOT EXISTS atlas_finance_credit_no_delete BEFORE DELETE ON atlas_finance_credits BEGIN SELECT RAISE(ABORT,'finance_no_delete'); END;
CREATE TRIGGER IF NOT EXISTS atlas_finance_credit_no_update BEFORE UPDATE ON atlas_finance_credits BEGIN SELECT RAISE(ABORT,'finance_no_delete'); END;
CREATE TRIGGER IF NOT EXISTS atlas_finance_event_no_delete BEFORE DELETE ON atlas_finance_events BEGIN SELECT RAISE(ABORT,'finance_no_delete'); END;
CREATE TRIGGER IF NOT EXISTS atlas_finance_event_no_update BEFORE UPDATE ON atlas_finance_events BEGIN SELECT RAISE(ABORT,'finance_no_delete'); END;
