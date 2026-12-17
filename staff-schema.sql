-- Staff identity deliberately separate from customer accounts and the owner secret.
CREATE TABLE IF NOT EXISTS atlas_staff (
 id TEXT PRIMARY KEY, email TEXT NOT NULL UNIQUE, name TEXT NOT NULL,
 role TEXT NOT NULL CHECK(role IN ('manager','warehouse_origin','warehouse_hub','courier')),
 key_hash TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1 CHECK(active IN (0,1)),
 key_version INTEGER NOT NULL DEFAULT 1, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS atlas_staff_sessions (
 token_hash TEXT PRIMARY KEY, staff_id TEXT NOT NULL, key_version INTEGER NOT NULL,
 expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS atlas_staff_session_user ON atlas_staff_sessions(staff_id);
CREATE TABLE IF NOT EXISTS atlas_staff_training (
 staff_id TEXT NOT NULL, module_id TEXT NOT NULL, completed_at TEXT NOT NULL,
 PRIMARY KEY(staff_id,module_id)
);
CREATE TABLE IF NOT EXISTS atlas_staff_cargo_audit (
 id TEXT PRIMARY KEY, unit_id TEXT NOT NULL, unit_version INTEGER NOT NULL,
 actor_id TEXT NOT NULL, actor_name TEXT NOT NULL, actor_role TEXT NOT NULL,
 action TEXT NOT NULL, occurred_at TEXT NOT NULL,
 UNIQUE(unit_id,unit_version)
);
CREATE INDEX IF NOT EXISTS atlas_staff_cargo_audit_unit ON atlas_staff_cargo_audit(unit_id,unit_version);
