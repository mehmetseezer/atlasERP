-- KDV beyanname hazırlığı ve dağıtım şablonları (Modül Kitapçığı accounting, "Varlıklar").

-- Dönem başına tek kayıt. Taslakta satırlar finans belgelerinden hesaplanır; `content` yalnızca kesin
-- hazırlıkta doludur ve beyan edilen tablonun değişmeyen kopyasıdır.
CREATE TABLE accounting_vat_returns (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  period_id TEXT NOT NULL REFERENCES accounting_periods (id),
  status TEXT NOT NULL CHECK (status IN ('draft','final')),
  -- Elle girilen önceki dönem devri; boşsa önceki hazırlıktan ya da 190 bakiyesinden gelir
  carried_in TEXT NOT NULL DEFAULT '',
  adjustments TEXT NOT NULL DEFAULT '[]',
  content TEXT NOT NULL DEFAULT '',
  finalized_at TEXT NOT NULL DEFAULT '',
  finalized_by TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX accounting_vat_returns_period_uq ON accounting_vat_returns (company_id, period_id);

-- Hangi taksitin yazıldığı fişlerden bulunur (source_type 'recurring', source_id şablon); burada sayaç tutulmaz.
CREATE TABLE accounting_recurring_entries (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  name TEXT NOT NULL,
  -- expense: giderleştirme (180 → 770), income: gelir yazma (380 → 600)
  kind TEXT NOT NULL CHECK (kind IN ('expense','income')),
  account_from_id TEXT NOT NULL REFERENCES accounting_accounts (id),
  account_to_id TEXT NOT NULL REFERENCES accounting_accounts (id),
  cost_center_id TEXT REFERENCES accounting_cost_centers (id),
  total TEXT NOT NULL,
  start_month TEXT NOT NULL,
  months INTEGER NOT NULL CHECK (months BETWEEN 1 AND 120),
  is_stopped INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX accounting_recurring_entries_ix ON accounting_recurring_entries (company_id, is_stopped);
