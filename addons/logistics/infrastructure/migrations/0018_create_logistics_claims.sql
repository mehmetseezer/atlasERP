-- logistics · Hasar ve eksik mal (üreten: atlas make:entity)
CREATE TABLE logistics_claims (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  order_id TEXT NOT NULL REFERENCES logistics_orders (id),
  kind TEXT NOT NULL,
  found_on TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  claim_amount TEXT,
  agreed_amount TEXT,
  liable TEXT NOT NULL,
  recover_amount TEXT,
  policy_no TEXT NOT NULL DEFAULT '',
  owner_id TEXT NOT NULL,
  invoice_id TEXT,
  close_reason TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX logistics_claims_number_uq ON logistics_claims (company_id, number);
CREATE INDEX logistics_claims_status_ix ON logistics_claims (company_id, status);
CREATE INDEX logistics_claims_order_id_ix ON logistics_claims (company_id, order_id);
CREATE INDEX logistics_claims_owner_id_ix ON logistics_claims (company_id, owner_id);
CREATE INDEX logistics_claims_invoice_id_ix ON logistics_claims (company_id, invoice_id);
