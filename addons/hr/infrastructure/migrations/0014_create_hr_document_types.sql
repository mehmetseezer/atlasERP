-- hr · Belge türleri (üreten: atlas make:entity)
CREATE TABLE hr_document_types (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  requirement TEXT NOT NULL,
  validity_months INTEGER,
  active INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX hr_document_types_code_uq ON hr_document_types (company_id, code);
