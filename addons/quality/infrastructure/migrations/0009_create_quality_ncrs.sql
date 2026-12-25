-- quality · Uygunsuzluklar (üreten: atlas make:entity)
CREATE TABLE quality_ncrs (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  subject TEXT NOT NULL DEFAULT '',
  source_type TEXT NOT NULL,
  source_ref TEXT NOT NULL DEFAULT '',
  type_id TEXT REFERENCES quality_ncr_types (id),
  severity TEXT NOT NULL,
  variant_id TEXT,
  lot_no TEXT NOT NULL DEFAULT '',
  qty TEXT,
  supplier_id TEXT,
  customer_id TEXT,
  responsible_id TEXT,
  capa_id TEXT REFERENCES quality_capas (id),
  description TEXT NOT NULL DEFAULT '',
  inspection_id TEXT REFERENCES quality_inspections (id),
  warehouse_id TEXT NOT NULL DEFAULT '',
  held INTEGER NOT NULL DEFAULT 0,
  serials TEXT NOT NULL DEFAULT '',
  disposition TEXT,
  disposition_note TEXT NOT NULL DEFAULT '',
  cost TEXT,
  closed_on TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX quality_ncrs_number_uq ON quality_ncrs (company_id, number);
CREATE INDEX quality_ncrs_status_ix ON quality_ncrs (company_id, status);
CREATE INDEX quality_ncrs_type_id_ix ON quality_ncrs (company_id, type_id);
CREATE INDEX quality_ncrs_variant_id_ix ON quality_ncrs (company_id, variant_id);
CREATE INDEX quality_ncrs_supplier_id_ix ON quality_ncrs (company_id, supplier_id);
CREATE INDEX quality_ncrs_customer_id_ix ON quality_ncrs (company_id, customer_id);
CREATE INDEX quality_ncrs_responsible_id_ix ON quality_ncrs (company_id, responsible_id);
CREATE INDEX quality_ncrs_capa_id_ix ON quality_ncrs (company_id, capa_id);
CREATE INDEX quality_ncrs_inspection_id_ix ON quality_ncrs (company_id, inspection_id);
