-- assets · Bekleyen edinimler (üreten: atlas make:entity)
CREATE TABLE assets_pending_acquisitions (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  invoice_no TEXT NOT NULL DEFAULT '',
  invoice_date TEXT NOT NULL,
  vendor_bill_id TEXT NOT NULL,
  invoice_line_id TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  qty TEXT NOT NULL,
  amount TEXT NOT NULL,
  asset_id TEXT REFERENCES assets_assets (id),
  status TEXT NOT NULL DEFAULT 'pending',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX assets_pending_acquisitions_company_ix ON assets_pending_acquisitions (company_id);
CREATE INDEX assets_pending_acquisitions_status_ix ON assets_pending_acquisitions (company_id, status);
CREATE INDEX assets_pending_acquisitions_vendor_bill_id_ix ON assets_pending_acquisitions (company_id, vendor_bill_id);
CREATE INDEX assets_pending_acquisitions_asset_id_ix ON assets_pending_acquisitions (company_id, asset_id);
