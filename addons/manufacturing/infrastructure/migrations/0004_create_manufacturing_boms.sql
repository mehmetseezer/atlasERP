-- manufacturing · Ürün reçeteleri (üreten: atlas make:entity)
CREATE TABLE manufacturing_boms (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  code TEXT NOT NULL DEFAULT '',
  variant_id TEXT NOT NULL,
  revision TEXT NOT NULL DEFAULT '',
  kind TEXT NOT NULL,
  qty TEXT NOT NULL,
  routing_id TEXT REFERENCES manufacturing_routings (id),
  valid_from TEXT,
  valid_to TEXT,
  is_default INTEGER NOT NULL DEFAULT 0,
  notes TEXT NOT NULL DEFAULT '',
  status TEXT NOT NULL DEFAULT 'draft',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX manufacturing_boms_code_uq ON manufacturing_boms (company_id, code);
CREATE INDEX manufacturing_boms_status_ix ON manufacturing_boms (company_id, status);
CREATE INDEX manufacturing_boms_variant_id_ix ON manufacturing_boms (company_id, variant_id);
CREATE INDEX manufacturing_boms_routing_id_ix ON manufacturing_boms (company_id, routing_id);
CREATE TABLE manufacturing_bom_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  bom_id TEXT NOT NULL REFERENCES manufacturing_boms (id),
  sequence INTEGER NOT NULL,
  variant_id TEXT NOT NULL,
  qty TEXT NOT NULL,
  uom_code TEXT NOT NULL DEFAULT '',
  scrap_percent TEXT NOT NULL,
  operation_no INTEGER
);
CREATE INDEX manufacturing_bom_lines_bom_id_ix ON manufacturing_bom_lines (company_id, bom_id, sequence);
CREATE INDEX manufacturing_bom_lines_variant_id_ix ON manufacturing_bom_lines (company_id, variant_id);
