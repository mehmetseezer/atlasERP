-- hr · Departmanlar: yeni alanlar (üreten: atlas make:entity --update)
ALTER TABLE hr_departments ADD COLUMN manager_id TEXT REFERENCES hr_employees (id);
CREATE INDEX hr_departments_manager_id_ix ON hr_departments (company_id, manager_id);
