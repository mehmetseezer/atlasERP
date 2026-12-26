-- hr · Personel belgeleri (üreten: atlas make:entity)
CREATE TABLE hr_employee_documents (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  employee_id TEXT NOT NULL REFERENCES hr_employees (id),
  type_id TEXT NOT NULL REFERENCES hr_document_types (id),
  document_no TEXT NOT NULL DEFAULT '',
  issued_on TEXT NOT NULL,
  valid_until TEXT,
  responsible_user_id TEXT,
  notes TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX hr_employee_documents_number_uq ON hr_employee_documents (company_id, number);
CREATE INDEX hr_employee_documents_employee_id_ix ON hr_employee_documents (company_id, employee_id);
CREATE INDEX hr_employee_documents_type_id_ix ON hr_employee_documents (company_id, type_id);
CREATE INDEX hr_employee_documents_responsible_user_id_ix ON hr_employee_documents (company_id, responsible_user_id);
