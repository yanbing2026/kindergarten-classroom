-- TEST-010-B1b staging-only fault injection schema.
-- Apply ONLY to blockquest-classroom-staging.
-- Never apply this file to production D1.
-- This file is intentionally separate from worker/schema.sql.

CREATE TABLE IF NOT EXISTS fault_inject_nonce (
  nonce_hash TEXT PRIMARY KEY NOT NULL,
  run_id TEXT NOT NULL,
  account_name TEXT NOT NULL,
  player_id INTEGER NOT NULL,
  consumed INTEGER NOT NULL DEFAULT 0,
  consumed_at INTEGER,
  expires_at INTEGER NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS fault_inject_counter (
  run_id TEXT PRIMARY KEY NOT NULL,
  count INTEGER NOT NULL DEFAULT 0,
  max_count INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_fault_inject_nonce_run_id
  ON fault_inject_nonce(run_id);

CREATE INDEX IF NOT EXISTS idx_fault_inject_nonce_expires_at
  ON fault_inject_nonce(expires_at);

CREATE INDEX IF NOT EXISTS idx_fault_inject_counter_expires_at
  ON fault_inject_counter(expires_at);
