-- hr · İzin türleri (üreten: atlas make:entity)
CREATE TABLE hr_leave_types (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  is_paid INTEGER NOT NULL DEFAULT 0,
  affects_annual INTEGER NOT NULL DEFAULT 0,
  requires_document INTEGER NOT NULL DEFAULT 0,
  calendar_days INTEGER NOT NULL DEFAULT 0,
  max_days INTEGER,
  is_active INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX hr_leave_types_code_uq ON hr_leave_types (company_id, code);
