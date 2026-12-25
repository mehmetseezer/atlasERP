-- project · Projeler (üreten: atlas make:entity)
CREATE TABLE project_projects (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  name TEXT NOT NULL DEFAULT '',
  partner_id TEXT,
  billing_type TEXT NOT NULL,
  manager_user_id TEXT NOT NULL,
  privacy TEXT NOT NULL,
  start_date TEXT,
  end_date TEXT,
  budget_hours TEXT,
  budget_amount TEXT,
  currency_code TEXT NOT NULL,
  hourly_rate TEXT,
  tax_id TEXT,
  description TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX project_projects_code_uq ON project_projects (company_id, code);
CREATE INDEX project_projects_status_ix ON project_projects (company_id, status);
CREATE INDEX project_projects_partner_id_ix ON project_projects (company_id, partner_id);
CREATE INDEX project_projects_manager_user_id_ix ON project_projects (company_id, manager_user_id);
CREATE INDEX project_projects_tax_id_ix ON project_projects (company_id, tax_id);
