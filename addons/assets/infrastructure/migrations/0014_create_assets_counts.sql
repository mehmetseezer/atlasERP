-- assets · Kıymet sayımları (üreten: atlas make:entity)
CREATE TABLE assets_counts (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  counted_on TEXT NOT NULL,
  location_id TEXT REFERENCES assets_locations (id),
  counter_user_id TEXT,
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX assets_counts_number_uq ON assets_counts (company_id, number);
CREATE INDEX assets_counts_status_ix ON assets_counts (company_id, status);
CREATE INDEX assets_counts_location_id_ix ON assets_counts (company_id, location_id);
CREATE INDEX assets_counts_counter_user_id_ix ON assets_counts (company_id, counter_user_id);
