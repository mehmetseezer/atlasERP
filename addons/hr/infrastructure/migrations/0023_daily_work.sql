-- hr · İK'nın günü (ADR-0083): SGK bildirim takibi, çıkış bildirimi tarihi, belirli süreli sözleşmenin bitişi
ALTER TABLE hr_employments ADD COLUMN contract_end TEXT;
ALTER TABLE hr_employments ADD COLUMN notice_on TEXT;

ALTER TABLE hr_settings ADD COLUMN sgk_tracking_from TEXT;
ALTER TABLE hr_settings ADD COLUMN sgk_same_day INTEGER NOT NULL DEFAULT 0;
ALTER TABLE hr_settings ADD COLUMN responsible_user_id TEXT;

ALTER TABLE hr_leave_types ADD COLUMN sgk_report INTEGER NOT NULL DEFAULT 0;
UPDATE hr_leave_types SET sgk_report = 1 WHERE code IN ('RAPOR', 'DOGUM', 'DOGUM-COGUL');

-- Yalnızca verilen bildirimin satırı durur; bekleyenler istihdam ve izin kayıtlarından bulunur.
CREATE TABLE hr_sgk_filings (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  source_id TEXT NOT NULL,
  event_date TEXT NOT NULL,
  filed_on TEXT NOT NULL,
  reference TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX hr_sgk_filings_source_uq ON hr_sgk_filings (company_id, kind, source_id);
