-- Vergi takvimi (ADR-0082). Hangi beyannamenin ne zaman verileceği ayarlardan hesaplanır, saklanmaz; burada yalnızca
-- verildi kaydı, duyuruyla uzatılan gün ve vergi ön hesabının elle girilen kalemleri durur.
CREATE TABLE accounting_tax_filings (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  kind TEXT NOT NULL CHECK (kind IN ('vat1','vat2','withholding','provisional','annual','e_ledger')),
  -- YYYY-AA, YYYY-Qn ya da YYYY
  period TEXT NOT NULL,
  -- Uzatılan son gün; boşsa kanundaki gün
  due_date TEXT NOT NULL DEFAULT '',
  filed_on TEXT NOT NULL DEFAULT '',
  filed_by TEXT,
  reference TEXT NOT NULL DEFAULT '',
  amount TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  additions TEXT NOT NULL DEFAULT '',
  deductions TEXT NOT NULL DEFAULT '',
  losses TEXT NOT NULL DEFAULT '',
  credits TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX accounting_tax_filings_uq ON accounting_tax_filings (company_id, kind, period);

ALTER TABLE accounting_settings ADD COLUMN taxpayer_type TEXT NOT NULL DEFAULT 'corporate';
ALTER TABLE accounting_settings ADD COLUMN withholding_frequency TEXT NOT NULL DEFAULT 'monthly';
ALTER TABLE accounting_settings ADD COLUMN e_ledger TEXT NOT NULL DEFAULT 'none';
-- YYYY-AA; boşsa vergi takvimi başlatılmamıştır
ALTER TABLE accounting_settings ADD COLUMN tax_tracking_start TEXT NOT NULL DEFAULT '';
ALTER TABLE accounting_settings ADD COLUMN tax_notice_days INTEGER NOT NULL DEFAULT 3;
ALTER TABLE accounting_settings ADD COLUMN responsible_user_id TEXT;
