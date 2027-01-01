-- logistics · Düzenli işler (üreten: atlas make:entity)
CREATE TABLE logistics_schedules (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  order_id TEXT NOT NULL REFERENCES logistics_orders (id),
  mon INTEGER NOT NULL DEFAULT 0,
  tue INTEGER NOT NULL DEFAULT 0,
  wed INTEGER NOT NULL DEFAULT 0,
  thu INTEGER NOT NULL DEFAULT 0,
  fri INTEGER NOT NULL DEFAULT 0,
  sat INTEGER NOT NULL DEFAULT 0,
  sun INTEGER NOT NULL DEFAULT 0,
  lead_days INTEGER NOT NULL,
  starts_on TEXT NOT NULL,
  ends_on TEXT,
  active INTEGER NOT NULL DEFAULT 0,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE INDEX logistics_schedules_company_ix ON logistics_schedules (company_id);
CREATE INDEX logistics_schedules_order_id_ix ON logistics_schedules (company_id, order_id);
