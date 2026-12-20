-- purchase modülü, beşinci dilim (Modül Kitapçığı 15.4, 15.5 "RFQ", 15.6 iş kuralı 3): teklif isteği,
-- tedarikçi teklifleri ve karşılaştırma.
CREATE TABLE purchase_rfqs (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','sent','bids_received','awarded','cancelled')),
  supplier_ids TEXT NOT NULL DEFAULT '[]',
  deadline TEXT NOT NULL DEFAULT '',
  currency_code TEXT NOT NULL,
  terms_text TEXT NOT NULL DEFAULT '',
  estimated_total TEXT NOT NULL DEFAULT '0.00',
  buyer_user_id TEXT,
  winner_bid_id TEXT,
  award_reason TEXT NOT NULL DEFAULT '',
  order_id TEXT,
  sent_at TEXT NOT NULL DEFAULT '',
  awarded_at TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX purchase_rfqs_number_uq ON purchase_rfqs (company_id, number);
CREATE INDEX purchase_rfqs_status_ix ON purchase_rfqs (company_id, status);

CREATE TABLE purchase_rfq_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  rfq_id TEXT NOT NULL,
  sequence INTEGER NOT NULL,
  variant_id TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  qty TEXT NOT NULL,
  uom_code TEXT NOT NULL,
  estimated_price TEXT NOT NULL DEFAULT '',
  requisition_line_ids TEXT NOT NULL DEFAULT '[]'
);
CREATE INDEX purchase_rfq_lines_rfq_ix ON purchase_rfq_lines (company_id, rfq_id);

CREATE TABLE purchase_bids (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  rfq_id TEXT NOT NULL,
  supplier_id TEXT NOT NULL,
  received_at TEXT NOT NULL,
  valid_until TEXT NOT NULL DEFAULT '',
  currency_code TEXT NOT NULL,
  payment_term_id TEXT,
  lead_days INTEGER,
  notes TEXT NOT NULL DEFAULT '',
  is_winner INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX purchase_bids_supplier_uq ON purchase_bids (company_id, rfq_id, supplier_id);

CREATE TABLE purchase_bid_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  bid_id TEXT NOT NULL,
  rfq_line_id TEXT NOT NULL,
  unit_price TEXT NOT NULL,
  discount TEXT NOT NULL DEFAULT '0',
  qty_offered TEXT NOT NULL,
  lead_days INTEGER
);
CREATE INDEX purchase_bid_lines_bid_ix ON purchase_bid_lines (company_id, bid_id);
