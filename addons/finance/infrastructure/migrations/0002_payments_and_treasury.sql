-- finance modülü, ikinci dilim (Modül Kitapçığı finance, "Varlıklar"): kasa, banka hesabı, kasa ve
-- banka fişi (virman dahil), tahsilat/ödeme, kapatma bağı ve finans ayarları.
CREATE TABLE finance_cashboxes (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  currency_code TEXT NOT NULL,
  -- Doluysa kasayı yalnızca sorumlusu ve finance.cash.read-all izni olanlar görür
  responsible_user_id TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX finance_cashboxes_code_uq ON finance_cashboxes (company_id, code);

CREATE TABLE finance_bank_accounts (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL,
  name TEXT NOT NULL,
  bank_id TEXT,
  branch TEXT NOT NULL DEFAULT '',
  iban TEXT NOT NULL DEFAULT '',
  account_no TEXT NOT NULL DEFAULT '',
  currency_code TEXT NOT NULL,
  type TEXT NOT NULL DEFAULT 'current' CHECK (type IN ('current','credit_card','pos','loan')),
  is_active INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX finance_bank_accounts_code_uq ON finance_bank_accounts (company_id, code);

-- Kasa fişi, elle girilen banka hareketi ve virman. Kaynak ve (virmanda) hedef hesap kasa ya da bankadır.
CREATE TABLE finance_cash_entries (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT,
  date TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('in','out','transfer')),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','posted','cancelled')),
  cashbox_id TEXT,
  bank_account_id TEXT,
  target_cashbox_id TEXT,
  target_bank_account_id TEXT,
  currency_code TEXT NOT NULL,
  rate TEXT NOT NULL DEFAULT '1',
  amount TEXT NOT NULL,
  amount_local TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  cancel_reason TEXT NOT NULL DEFAULT '',
  posted_at TEXT NOT NULL DEFAULT '',
  posted_by TEXT,
  cancelled_at TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX finance_cash_entries_number_uq ON finance_cash_entries (company_id, number);
CREATE INDEX finance_cash_entries_list_ix ON finance_cash_entries (company_id, date);

CREATE TABLE finance_payments (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT,
  -- in: tahsilat, out: ödeme
  direction TEXT NOT NULL CHECK (direction IN ('in','out')),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','posted','cancelled')),
  partner_id TEXT NOT NULL,
  date TEXT NOT NULL,
  method TEXT NOT NULL CHECK (method IN ('cash','bank','credit_card','cheque','note','offset')),
  cashbox_id TEXT,
  bank_account_id TEXT,
  currency_code TEXT NOT NULL,
  rate TEXT NOT NULL DEFAULT '1',
  amount TEXT NOT NULL,
  amount_local TEXT NOT NULL,
  -- Faturaya dağıtılmamış (avans) tutar; yalnızca kesinleşmiş kayıtta anlamlıdır
  residual TEXT NOT NULL DEFAULT '0.00',
  is_advance INTEGER NOT NULL DEFAULT 0,
  reference TEXT NOT NULL DEFAULT '',
  notes TEXT NOT NULL DEFAULT '',
  source_module TEXT NOT NULL DEFAULT '',
  source_type TEXT NOT NULL DEFAULT '',
  source_id TEXT NOT NULL DEFAULT '',
  idempotency_key TEXT,
  cancel_reason TEXT NOT NULL DEFAULT '',
  posted_at TEXT NOT NULL DEFAULT '',
  posted_by TEXT,
  cancelled_at TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX finance_payments_number_uq ON finance_payments (company_id, direction, number);
CREATE UNIQUE INDEX finance_payments_idempotency_uq ON finance_payments (company_id, idempotency_key);
CREATE INDEX finance_payments_partner_ix ON finance_payments (company_id, partner_id, status);
CREATE INDEX finance_payments_list_ix ON finance_payments (company_id, direction, date);

-- Taslaktaki dağıtım planı; kesinleşince finance_reconciliations yazılır ve o tablo esastır.
CREATE TABLE finance_payment_allocations (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  payment_id TEXT NOT NULL,
  invoice_id TEXT NOT NULL,
  installment_id TEXT,
  amount TEXT NOT NULL
);
CREATE INDEX finance_payment_allocations_payment_ix ON finance_payment_allocations (company_id, payment_id);

-- Borç ve alacak hareketi arasındaki bağ. Fatura tarafı taksit bazındadır; tutar belge para
-- birimindedir. fx_diff yerel farktır (alacak − borç; pozitif: kur farkı geliri), yalnızca hesaplanır.
CREATE TABLE finance_reconciliations (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  partner_id TEXT NOT NULL,
  debit_entry_id TEXT NOT NULL,
  debit_installment_id TEXT,
  credit_entry_id TEXT NOT NULL,
  credit_installment_id TEXT,
  currency_code TEXT NOT NULL,
  -- Yerel (borç hareketinin kuruyla)
  amount TEXT NOT NULL,
  amount_currency TEXT NOT NULL,
  fx_diff TEXT NOT NULL DEFAULT '0.00',
  date TEXT NOT NULL,
  auto INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX finance_reconciliations_partner_ix ON finance_reconciliations (company_id, partner_id);
CREATE INDEX finance_reconciliations_debit_ix ON finance_reconciliations (company_id, debit_entry_id);
CREATE INDEX finance_reconciliations_credit_ix ON finance_reconciliations (company_id, credit_entry_id);

-- Kasa ve banka defteri: yalnızca ekleme; hesap bakiyesi hareketlerin toplamıdır, iptal ters kayıttır.
CREATE TABLE finance_money_moves (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  account_type TEXT NOT NULL CHECK (account_type IN ('cashbox','bank')),
  account_id TEXT NOT NULL,
  date TEXT NOT NULL,
  doc_type TEXT NOT NULL CHECK (doc_type IN ('payment','payment_cancel','entry','entry_cancel')),
  doc_id TEXT NOT NULL,
  doc_no TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  currency_code TEXT NOT NULL,
  amount_in TEXT NOT NULL DEFAULT '0.00',
  amount_out TEXT NOT NULL DEFAULT '0.00',
  created_at TEXT NOT NULL
);
CREATE INDEX finance_money_moves_account_ix ON finance_money_moves (company_id, account_type, account_id, date);

CREATE TABLE finance_settings (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  auto_reconcile INTEGER NOT NULL DEFAULT 1,
  allow_negative_cash INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX finance_settings_company_uq ON finance_settings (company_id);
