-- hr · Belge zorunlulukları (üreten: atlas make:entity)
CREATE TABLE hr_document_requirements (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  type_id TEXT NOT NULL REFERENCES hr_document_types (id),
  position_id TEXT NOT NULL REFERENCES hr_positions (id),
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX hr_document_requirements_company_ix ON hr_document_requirements (company_id);
CREATE INDEX hr_document_requirements_type_id_ix ON hr_document_requirements (company_id, type_id);
CREATE INDEX hr_document_requirements_position_id_ix ON hr_document_requirements (company_id, position_id);
CREATE UNIQUE INDEX hr_document_requirements_type_id_position_id_uq ON hr_document_requirements (company_id, type_id, position_id);
