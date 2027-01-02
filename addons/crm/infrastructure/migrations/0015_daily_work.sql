-- crm · Günlük iş (ADR-0084): aktivitenin saati ve görüşmenin sonucu ('' | reached | no_answer)
ALTER TABLE crm_activities ADD COLUMN due_time TEXT NOT NULL DEFAULT '';
ALTER TABLE crm_activities ADD COLUMN result TEXT NOT NULL DEFAULT '';
CREATE INDEX crm_activities_due_on_ix ON crm_activities (company_id, status, due_on);
