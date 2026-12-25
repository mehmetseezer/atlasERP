-- pos · Kasalar ve ÖKC (üreten: atlas make:entity)
CREATE TABLE pos_registers (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  store_id TEXT NOT NULL REFERENCES pos_stores (id),
  cashbox_id TEXT NOT NULL DEFAULT '',
  card_account_id TEXT NOT NULL DEFAULT '',
  ecr_provider TEXT NOT NULL DEFAULT '',
  ecr_device_id TEXT NOT NULL DEFAULT '',
  ecr_model TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX pos_registers_code_uq ON pos_registers (company_id, code);
CREATE INDEX pos_registers_store_id_ix ON pos_registers (company_id, store_id);
