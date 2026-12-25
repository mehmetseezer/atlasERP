-- quality · AQL tabloları (üreten: atlas make:entity)
CREATE TABLE quality_aql_tables (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  active INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX quality_aql_tables_code_uq ON quality_aql_tables (company_id, code);
CREATE TABLE quality_aql_table_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  aql_table_id TEXT NOT NULL REFERENCES quality_aql_tables (id),
  sequence INTEGER NOT NULL,
  lot_from INTEGER NOT NULL,
  lot_to INTEGER,
  sample_size INTEGER NOT NULL,
  accept_number INTEGER NOT NULL
);
CREATE INDEX quality_aql_table_lines_aql_table_id_ix ON quality_aql_table_lines (company_id, aql_table_id, sequence);
