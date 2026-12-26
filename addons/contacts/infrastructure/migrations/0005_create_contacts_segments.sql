-- contacts · Segmentler (üreten: atlas make:entity)
CREATE TABLE contacts_segments (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX contacts_segments_company_ix ON contacts_segments (company_id);
CREATE UNIQUE INDEX contacts_segments_name_uq ON contacts_segments (company_id, name) WHERE name <> '';
