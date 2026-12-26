-- crm · Satış tahmini: fırsatın kapandığı gün; eski kayıtlarda son değişiklik günü
ALTER TABLE crm_opportunities ADD COLUMN closed_on TEXT;
UPDATE crm_opportunities SET closed_on = substr(updated_at, 1, 10) WHERE status IN ('won', 'lost');
CREATE INDEX crm_opportunities_closed_on_ix ON crm_opportunities (company_id, closed_on);
-- crm · Web formu: dışarıya açık adresin anahtarı ve gelen gönderimler
ALTER TABLE crm_web_forms ADD COLUMN token TEXT NOT NULL DEFAULT '';
ALTER TABLE crm_web_forms ADD COLUMN submission_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE crm_web_forms ADD COLUMN last_submission_at TEXT;
