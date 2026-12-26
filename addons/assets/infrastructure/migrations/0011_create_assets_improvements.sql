-- assets · Değer artışları (üreten: atlas make:entity)
CREATE TABLE assets_improvements (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  asset_id TEXT NOT NULL REFERENCES assets_assets (id),
  happened_on TEXT NOT NULL,
  amount TEXT NOT NULL,
  extra_life_months INTEGER,
  description TEXT NOT NULL DEFAULT '',
  vendor_bill_id TEXT,
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX assets_improvements_number_uq ON assets_improvements (company_id, number);
CREATE INDEX assets_improvements_status_ix ON assets_improvements (company_id, status);
CREATE INDEX assets_improvements_asset_id_ix ON assets_improvements (company_id, asset_id);
CREATE INDEX assets_improvements_vendor_bill_id_ix ON assets_improvements (company_id, vendor_bill_id);
