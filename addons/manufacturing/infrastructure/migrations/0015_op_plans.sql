-- manufacturing · Planlama tahtasında planlamacının kararı (elle yazıldı, ADR-0018). Çizelgenin kendisi saklanmaz.
CREATE TABLE manufacturing_op_plans (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  work_order_id TEXT NOT NULL REFERENCES manufacturing_work_orders (id),
  -- Rota adımının sırası; planlanan iş emrinde operasyon satırı henüz yoktur
  sequence INTEGER NOT NULL,
  -- Sabitlenen başlangıç günü; boşsa önceki operasyondan hesaplanır
  start_date TEXT,
  -- Planlanan iş emrinde rotadakinin yerine geçen iş merkezi
  workcenter_id TEXT REFERENCES manufacturing_workcenters (id)
);
CREATE UNIQUE INDEX manufacturing_op_plans_step_uq ON manufacturing_op_plans (company_id, work_order_id, sequence);
