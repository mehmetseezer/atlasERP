-- Onay motoru (Modül Kitapçığı 5.3; base kural 8): kurallar, adımlar, talepler ve işlemler.
-- Tutarlar ondalık metin (ölçek 4); karşılaştırma domain/approval.ts içinde yapılır.
CREATE TABLE base_approval_rules (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  name TEXT NOT NULL,
  document_type TEXT NOT NULL,
  priority INTEGER NOT NULL DEFAULT 100,
  min_amount TEXT,
  max_amount TEXT,
  currency TEXT,
  is_active INTEGER NOT NULL DEFAULT 1,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX base_approval_rules_lookup_idx ON base_approval_rules (company_id, document_type, priority);

CREATE TABLE base_approval_rule_steps (
  rule_id TEXT NOT NULL,
  company_id TEXT NOT NULL,
  step INTEGER NOT NULL,
  approver_type TEXT NOT NULL,
  approver_id TEXT NOT NULL,
  PRIMARY KEY (rule_id, step)
);
CREATE INDEX base_approval_rule_steps_company_idx ON base_approval_rule_steps (company_id, rule_id);

CREATE TABLE base_approval_requests (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  no TEXT NOT NULL,
  document_type TEXT NOT NULL,
  document_id TEXT NOT NULL,
  document_no TEXT NOT NULL,
  title TEXT NOT NULL,
  amount TEXT,
  currency TEXT,
  link TEXT,
  rule_id TEXT NOT NULL,
  rule_name TEXT NOT NULL,
  step INTEGER NOT NULL,
  step_count INTEGER NOT NULL,
  status TEXT NOT NULL,
  requested_by TEXT NOT NULL,
  requested_at TEXT NOT NULL,
  decided_at TEXT,
  version INTEGER NOT NULL DEFAULT 1
);
CREATE INDEX base_approval_requests_doc_idx ON base_approval_requests (company_id, document_type, document_id);
CREATE INDEX base_approval_requests_status_idx ON base_approval_requests (company_id, status);

-- Talep açıldığında her adımın onaylayıcıları dondurulur (sonradan rol değişse de akış değişmez).
CREATE TABLE base_approval_request_approvers (
  request_id TEXT NOT NULL,
  company_id TEXT NOT NULL,
  step INTEGER NOT NULL,
  approver_type TEXT NOT NULL,
  approver_ref TEXT NOT NULL,
  user_id TEXT NOT NULL,
  PRIMARY KEY (request_id, step, user_id)
);
CREATE INDEX base_approval_request_approvers_request_idx ON base_approval_request_approvers (company_id, request_id, step);
CREATE INDEX base_approval_request_approvers_user_idx ON base_approval_request_approvers (company_id, user_id);

CREATE TABLE base_approval_actions (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  request_id TEXT NOT NULL,
  step INTEGER NOT NULL,
  user_id TEXT NOT NULL,
  on_behalf_of TEXT,
  action TEXT NOT NULL,
  comment TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX base_approval_actions_request_idx ON base_approval_actions (company_id, request_id, step);
CREATE INDEX base_approval_actions_user_idx ON base_approval_actions (company_id, user_id);
