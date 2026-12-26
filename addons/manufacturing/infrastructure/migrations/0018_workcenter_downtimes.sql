-- manufacturing · İş merkezinin arıza ve bakım duruşları (elle yazıldı, ADR-0041). OEE raporu bunlardan hesaplanır.
CREATE TABLE manufacturing_workcenter_downtimes (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  workcenter_id TEXT NOT NULL REFERENCES manufacturing_workcenters (id),
  kind TEXT NOT NULL CHECK (kind IN ('down', 'maintenance')),
  reason TEXT NOT NULL DEFAULT '',
  started_at TEXT NOT NULL,
  -- Boşsa duruş sürüyor
  ended_at TEXT
);
CREATE INDEX manufacturing_workcenter_downtimes_center_ix ON manufacturing_workcenter_downtimes (company_id, workcenter_id, started_at);
CREATE UNIQUE INDEX manufacturing_workcenter_downtimes_open_uq ON manufacturing_workcenter_downtimes (company_id, workcenter_id) WHERE ended_at IS NULL;
-- Şu an duran iş merkezlerinin duruşu son değişiklikten başlatılır.
INSERT INTO manufacturing_workcenter_downtimes (id, company_id, workcenter_id, kind, reason, started_at)
SELECT id, company_id, id, status, down_reason, updated_at FROM manufacturing_workcenters WHERE status IN ('down', 'maintenance');
CREATE INDEX manufacturing_wo_operations_finished_ix ON manufacturing_wo_operations (company_id, finished_at);
