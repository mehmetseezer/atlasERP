-- purchase modülü, üçüncü dilim (Modül Kitapçığı 15.4, 15.5 "Talep"): satın alma talebi ve satırları.
CREATE TABLE purchase_requisitions (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  status TEXT NOT NULL DEFAULT 'draft'
    CHECK (status IN ('draft','submitted','approved','rejected','in_progress','done','cancelled')),
  source TEXT NOT NULL DEFAULT 'manual' CHECK (source IN ('manual','reorder','api')),
  origin_ref TEXT NOT NULL DEFAULT '',
  requested_by TEXT,
  department TEXT NOT NULL DEFAULT '',
  cost_center_id TEXT,
  warehouse_id TEXT,
  needed_by TEXT NOT NULL DEFAULT '',
  reason TEXT NOT NULL DEFAULT '',
  estimated_total TEXT NOT NULL DEFAULT '0.00',
  approval_request_id TEXT,
  decision_note TEXT NOT NULL DEFAULT '',
  submitted_at TEXT NOT NULL DEFAULT '',
  approved_at TEXT NOT NULL DEFAULT '',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX purchase_requisitions_number_uq ON purchase_requisitions (company_id, number);
CREATE INDEX purchase_requisitions_status_ix ON purchase_requisitions (company_id, status);
CREATE INDEX purchase_requisitions_requester_ix ON purchase_requisitions (company_id, requested_by);

CREATE TABLE purchase_requisition_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  requisition_id TEXT NOT NULL,
  sequence INTEGER NOT NULL,
  variant_id TEXT,
  description TEXT NOT NULL DEFAULT '',
  qty TEXT NOT NULL,
  uom_code TEXT NOT NULL,
  estimated_price TEXT NOT NULL DEFAULT '',
  suggested_supplier_id TEXT,
  needed_by TEXT NOT NULL DEFAULT '',
  rfq_line_id TEXT,
  order_id TEXT,
  order_line_id TEXT
);
CREATE INDEX purchase_requisition_lines_req_ix ON purchase_requisition_lines (company_id, requisition_id);
CREATE INDEX purchase_requisition_lines_order_ix ON purchase_requisition_lines (company_id, order_id);
