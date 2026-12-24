-- assets · Elden çıkarmalar (üreten: atlas make:entity)
CREATE TABLE assets_disposals (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  asset_id TEXT NOT NULL REFERENCES assets_assets (id),
  kind TEXT NOT NULL,
  disposed_on TEXT NOT NULL,
  sale_amount TEXT,
  buyer_id TEXT NOT NULL DEFAULT '',
  sale_tax_id TEXT NOT NULL DEFAULT '',
  invoice_id TEXT,
  cost TEXT,
  accumulated TEXT,
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX assets_disposals_number_uq ON assets_disposals (company_id, number);
CREATE INDEX assets_disposals_status_ix ON assets_disposals (company_id, status);
CREATE INDEX assets_disposals_asset_id_ix ON assets_disposals (company_id, asset_id);
CREATE INDEX assets_disposals_invoice_id_ix ON assets_disposals (company_id, invoice_id);
