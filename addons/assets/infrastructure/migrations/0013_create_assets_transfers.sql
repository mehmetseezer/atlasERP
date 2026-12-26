-- assets · Kıymet transferleri (üreten: atlas make:entity)
CREATE TABLE assets_transfers (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  happened_on TEXT NOT NULL,
  location_id TEXT REFERENCES assets_locations (id),
  custodian_user_id TEXT,
  cost_center TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX assets_transfers_number_uq ON assets_transfers (company_id, number);
CREATE INDEX assets_transfers_status_ix ON assets_transfers (company_id, status);
CREATE INDEX assets_transfers_location_id_ix ON assets_transfers (company_id, location_id);
CREATE INDEX assets_transfers_custodian_user_id_ix ON assets_transfers (company_id, custodian_user_id);
CREATE TABLE assets_transfer_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  transfer_id TEXT NOT NULL REFERENCES assets_transfers (id),
  sequence INTEGER NOT NULL,
  asset_id TEXT NOT NULL REFERENCES assets_assets (id),
  note TEXT NOT NULL DEFAULT ''
);
CREATE INDEX assets_transfer_lines_transfer_id_ix ON assets_transfer_lines (company_id, transfer_id, sequence);
CREATE INDEX assets_transfer_lines_asset_id_ix ON assets_transfer_lines (company_id, asset_id);
