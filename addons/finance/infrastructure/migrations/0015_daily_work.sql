-- finance · Günlük iş (ADR-0081): tahsilat görüşmeleri, düzenli ödemeler, ödemesi durdurulan fatura
CREATE TABLE finance_collection_notes (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  partner_id TEXT NOT NULL,
  date TEXT NOT NULL,
  channel TEXT NOT NULL CHECK (channel IN ('call','email','visit','message')),
  result TEXT NOT NULL CHECK (result IN ('promised','reminded','unreachable','disputed','follow_up')),
  -- Yalnızca ödeme sözünde; tutar TL'dir
  promise_date TEXT NOT NULL DEFAULT '',
  promise_amount TEXT NOT NULL DEFAULT '',
  -- Müşteriyle yeniden ilgilenilecek gün; sözde söz verilen gündür
  follow_up_on TEXT NOT NULL,
  contact_name TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  -- Görüşme anındaki vadesi geçmiş alacak (TL)
  overdue TEXT NOT NULL,
  created_by TEXT,
  created_at TEXT NOT NULL
);
CREATE INDEX finance_collection_notes_partner_ix ON finance_collection_notes (company_id, partner_id, created_at);

CREATE TABLE finance_planned_payments (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  name TEXT NOT NULL,
  -- entry: kasa/banka fişi (vergi, SGK…), partner: faturası gelecek cari (kira…), loan: kredi taksiti
  kind TEXT NOT NULL CHECK (kind IN ('entry','partner','loan')),
  purpose TEXT NOT NULL DEFAULT '',
  partner_id TEXT,
  loan_account_id TEXT,
  -- TL, tahmini; kesin tutar öderken girilir
  amount TEXT NOT NULL,
  frequency TEXT NOT NULL CHECK (frequency IN ('once','monthly','quarterly','yearly')),
  next_date TEXT NOT NULL,
  -- Ayın günü: 31 yazılan ödeme kısa ayda ayın son günündedir
  anchor_day INTEGER NOT NULL,
  end_date TEXT NOT NULL DEFAULT '',
  cashbox_id TEXT,
  bank_account_id TEXT,
  note TEXT NOT NULL DEFAULT '',
  is_active INTEGER NOT NULL DEFAULT 1,
  created_by TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX finance_planned_payments_next_ix ON finance_planned_payments (company_id, is_active, next_date);

-- Alış faturasının ödemesi durduruldu (itiraz, eksik mal): ödeme önerisine ve otomatik kapatmaya girmez
ALTER TABLE finance_invoices ADD COLUMN hold_reason TEXT NOT NULL DEFAULT '';
ALTER TABLE finance_invoices ADD COLUMN hold_at TEXT NOT NULL DEFAULT '';
ALTER TABLE finance_invoices ADD COLUMN hold_by TEXT;

-- Görüşme sonrası yeniden arama süresi, düzenli ödeme uyarısı ve tahsilat sorumlusu
ALTER TABLE finance_settings ADD COLUMN collection_follow_days INTEGER NOT NULL DEFAULT 3;
ALTER TABLE finance_settings ADD COLUMN planned_notice_days INTEGER NOT NULL DEFAULT 2;
ALTER TABLE finance_settings ADD COLUMN collection_owner_user_id TEXT;
