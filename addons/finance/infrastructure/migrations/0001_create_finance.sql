-- finance modülü, birinci dilim (Modül Kitapçığı finance, "Varlıklar"): fatura başlığı, satırları,
-- vergi dökümü, vade taksitleri ve cari hareket defteri. Tutarlar ondalık metin (float yok): birim
-- fiyat ölçek 4, miktar ölçek 3, tutarlar para biriminin küçük birimine yuvarlı. Döviz kaydında
-- işlem para birimi tutarı ve yerel (TRY) tutar birlikte saklanır; kur belge tarihinde sabitlenir.
CREATE TABLE finance_invoices (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  -- Taslakta NULL; kesinleşince seriden (iş kuralı 1)
  number TEXT,
  direction TEXT NOT NULL CHECK (direction IN ('out','in')),
  type TEXT NOT NULL CHECK (type IN ('sale','purchase','sale_return','purchase_return','freelance','expense_slip')),
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','pending_approval','posted','cancelled')),
  partner_id TEXT NOT NULL,
  invoice_date TEXT NOT NULL,
  due_date TEXT NOT NULL,
  -- 1: vade elle verildi (ödeme koşulundan hesaplanmaz)
  due_date_manual INTEGER NOT NULL DEFAULT 0,
  payment_term_id TEXT,
  currency_code TEXT NOT NULL,
  rate TEXT NOT NULL DEFAULT '1',
  subtotal TEXT NOT NULL DEFAULT '0.00',
  discount_total TEXT NOT NULL DEFAULT '0.00',
  tax_total TEXT NOT NULL DEFAULT '0.00',
  withholding_total TEXT NOT NULL DEFAULT '0.00',
  total TEXT NOT NULL DEFAULT '0.00',
  payable TEXT NOT NULL DEFAULT '0.00',
  total_local TEXT NOT NULL DEFAULT '0.00',
  payable_local TEXT NOT NULL DEFAULT '0.00',
  residual TEXT NOT NULL DEFAULT '0.00',
  supplier_invoice_no TEXT NOT NULL DEFAULT '',
  return_of_invoice_id TEXT,
  dispatch_refs TEXT NOT NULL DEFAULT '[]',
  source_module TEXT NOT NULL DEFAULT '',
  source_type TEXT NOT NULL DEFAULT '',
  source_id TEXT NOT NULL DEFAULT '',
  idempotency_key TEXT,
  edocument_policy TEXT NOT NULL DEFAULT 'auto' CHECK (edocument_policy IN ('auto','skip')),
  address_snapshot TEXT NOT NULL DEFAULT '{}',
  tax_profile_snapshot TEXT NOT NULL DEFAULT '{}',
  notes TEXT NOT NULL DEFAULT '',
  approval_request_id TEXT,
  cancel_reason TEXT NOT NULL DEFAULT '',
  posted_at TEXT NOT NULL DEFAULT '',
  posted_by TEXT,
  cancelled_at TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX finance_invoices_number_uq ON finance_invoices (company_id, type, number);
CREATE UNIQUE INDEX finance_invoices_idempotency_uq ON finance_invoices (company_id, idempotency_key);
CREATE INDEX finance_invoices_partner_ix ON finance_invoices (company_id, partner_id, status);
CREATE INDEX finance_invoices_source_ix ON finance_invoices (company_id, source_type, source_id);
CREATE INDEX finance_invoices_list_ix ON finance_invoices (company_id, direction, invoice_date);

CREATE TABLE finance_invoice_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  invoice_id TEXT NOT NULL,
  sequence INTEGER NOT NULL,
  variant_id TEXT,
  description TEXT NOT NULL DEFAULT '',
  qty TEXT NOT NULL,
  uom_code TEXT NOT NULL,
  unit_price TEXT NOT NULL,
  discount_rate TEXT NOT NULL DEFAULT '0/1',
  discount_amount TEXT NOT NULL DEFAULT '0.00',
  net_amount TEXT NOT NULL DEFAULT '0.00',
  tax_amount TEXT NOT NULL DEFAULT '0.00',
  withheld_amount TEXT NOT NULL DEFAULT '0.00',
  -- JSON: vergi kimlikleri
  tax_ids TEXT NOT NULL DEFAULT '[]',
  tax_text TEXT NOT NULL DEFAULT '',
  withholding_code TEXT NOT NULL DEFAULT '',
  exemption_code TEXT NOT NULL DEFAULT '',
  cost_center_id TEXT,
  analytic_tags TEXT NOT NULL DEFAULT '[]',
  account_role TEXT NOT NULL DEFAULT 'goods' CHECK (account_role IN ('goods','service','expense','asset')),
  source_module TEXT NOT NULL DEFAULT '',
  source_type TEXT NOT NULL DEFAULT '',
  source_id TEXT NOT NULL DEFAULT '',
  source_line_id TEXT NOT NULL DEFAULT ''
);
CREATE INDEX finance_invoice_lines_invoice_ix ON finance_invoice_lines (company_id, invoice_id, sequence);

CREATE TABLE finance_invoice_taxes (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  invoice_id TEXT NOT NULL,
  tax_id TEXT NOT NULL,
  tax_type TEXT NOT NULL,
  tax_code TEXT NOT NULL DEFAULT '',
  base_amount TEXT NOT NULL,
  rate TEXT NOT NULL,
  amount TEXT NOT NULL,
  withholding_code TEXT NOT NULL DEFAULT '',
  withheld_amount TEXT NOT NULL DEFAULT '0.00',
  exemption_code TEXT NOT NULL DEFAULT ''
);
CREATE INDEX finance_invoice_taxes_invoice_ix ON finance_invoice_taxes (company_id, invoice_id);

CREATE TABLE finance_installments (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  invoice_id TEXT NOT NULL,
  due_date TEXT NOT NULL,
  amount TEXT NOT NULL,
  residual TEXT NOT NULL
);
CREATE INDEX finance_installments_invoice_ix ON finance_installments (company_id, invoice_id);

-- İş kuralı 7: yalnızca ekleme; silme yok, iptal ters kayıttır.
CREATE TABLE finance_partner_ledger (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  partner_id TEXT NOT NULL,
  date TEXT NOT NULL,
  due_date TEXT NOT NULL,
  doc_type TEXT NOT NULL CHECK (doc_type IN ('invoice','invoice_cancel','payment','payment_cancel','opening')),
  doc_id TEXT NOT NULL,
  doc_no TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '',
  debit TEXT NOT NULL DEFAULT '0.00',
  credit TEXT NOT NULL DEFAULT '0.00',
  currency_code TEXT NOT NULL,
  amount_currency TEXT NOT NULL,
  rate TEXT NOT NULL DEFAULT '1',
  residual TEXT NOT NULL DEFAULT '0.00',
  is_opening INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL
);
CREATE INDEX finance_partner_ledger_partner_ix ON finance_partner_ledger (company_id, partner_id, date);
CREATE INDEX finance_partner_ledger_doc_ix ON finance_partner_ledger (company_id, doc_type, doc_id);
