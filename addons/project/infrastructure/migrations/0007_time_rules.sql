-- project · Zaman kaydı maliyeti ve ekip tekilliği
ALTER TABLE project_timesheets ADD COLUMN cost_rate TEXT;
CREATE INDEX project_timesheets_day_ix ON project_timesheets (company_id, user_id, work_date);
CREATE INDEX project_timesheets_invoice_ix ON project_timesheets (company_id, invoice_id);
CREATE UNIQUE INDEX project_members_user_uq ON project_members (company_id, project_id, user_id);
