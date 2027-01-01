-- logistics · Nakliyeciler (üreten: atlas make:entity)
CREATE TABLE logistics_carriers (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  partner_id TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL,
  licence TEXT,
  licence_no TEXT NOT NULL DEFAULT '',
  contact_name TEXT NOT NULL DEFAULT '',
  phone TEXT NOT NULL DEFAULT '',
  regions TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX logistics_carriers_company_ix ON logistics_carriers (company_id);
CREATE INDEX logistics_carriers_partner_id_ix ON logistics_carriers (company_id, partner_id);
CREATE UNIQUE INDEX logistics_carriers_partner_id_uq ON logistics_carriers (company_id, partner_id);
