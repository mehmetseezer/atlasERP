-- purchase modülü, altıncı dilim (Modül Kitapçığı 15.4, 15.6 iş kuralları 1, 7, 10): çerçeve
-- sözleşme ve ikmal önerileri.
CREATE TABLE purchase_agreements (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  supplier_id TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('price','quantity')),
  valid_from TEXT NOT NULL,
  valid_to TEXT NOT NULL,
  currency_code TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','active','cancelled')),
  notes TEXT NOT NULL DEFAULT '',
  buyer_user_id TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX purchase_agreements_number_uq ON purchase_agreements (company_id, number);
CREATE INDEX purchase_agreements_supplier_ix ON purchase_agreements (company_id, supplier_id, status);

CREATE TABLE purchase_agreement_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  agreement_id TEXT NOT NULL,
  sequence INTEGER NOT NULL,
  variant_id TEXT NOT NULL,
  unit_price TEXT NOT NULL,
  qty_committed TEXT NOT NULL DEFAULT '0',
  qty_ordered TEXT NOT NULL DEFAULT '0'
);
CREATE INDEX purchase_agreement_lines_agreement_ix ON purchase_agreement_lines (company_id, agreement_id);

CREATE TABLE purchase_reorder_suggestions (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  variant_id TEXT NOT NULL,
  warehouse_id TEXT NOT NULL DEFAULT '',
  qty TEXT NOT NULL,
  route TEXT NOT NULL DEFAULT 'buy',
  origin_ref TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open','done','dismissed')),
  target_type TEXT NOT NULL CHECK (target_type IN ('requisition','order')),
  target_id TEXT NOT NULL,
  target_line_id TEXT NOT NULL,
  times_suggested INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX purchase_reorder_suggestions_open_ix ON purchase_reorder_suggestions (company_id, variant_id, warehouse_id, status);
