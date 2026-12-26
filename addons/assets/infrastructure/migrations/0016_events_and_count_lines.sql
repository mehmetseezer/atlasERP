-- assets · Kıymet olayları, sayım satırları ve kıst amortisman (elle yazıldı)
-- Değer artışı, yeniden değerleme, transfer ve elden çıkarma: kartın "Olaylar" bölümü ve planın bedel tarihçesi
CREATE TABLE assets_events (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  asset_id TEXT NOT NULL REFERENCES assets_assets (id),
  type TEXT NOT NULL CHECK (type IN ('improvement','revaluation','transfer','disposal')),
  happened_on TEXT NOT NULL,
  source_id TEXT NOT NULL,
  source_no TEXT NOT NULL DEFAULT '',
  cost_delta TEXT,
  accumulated_delta TEXT,
  cost_before TEXT,
  accumulated_before TEXT,
  rate TEXT,
  from_location_id TEXT REFERENCES assets_locations (id),
  to_location_id TEXT REFERENCES assets_locations (id),
  from_custodian_id TEXT,
  to_custodian_id TEXT,
  from_cost_center TEXT NOT NULL DEFAULT '',
  to_cost_center TEXT NOT NULL DEFAULT '',
  note TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL
);
CREATE INDEX assets_events_asset_id_ix ON assets_events (company_id, asset_id, happened_on);
CREATE INDEX assets_events_source_id_ix ON assets_events (company_id, source_id);
CREATE INDEX assets_events_from_location_id_ix ON assets_events (company_id, from_location_id);
CREATE INDEX assets_events_to_location_id_ix ON assets_events (company_id, to_location_id);

CREATE TABLE assets_count_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  count_id TEXT NOT NULL REFERENCES assets_counts (id),
  asset_id TEXT NOT NULL REFERENCES assets_assets (id),
  -- Kartın sayım başlarken yazan yeri
  expected_location_id TEXT REFERENCES assets_locations (id),
  result TEXT NOT NULL DEFAULT 'pending' CHECK (result IN ('pending','found','unexpected','missing')),
  note TEXT NOT NULL DEFAULT '',
  scanned_at TEXT
);
CREATE UNIQUE INDEX assets_count_lines_asset_uq ON assets_count_lines (company_id, count_id, asset_id);
CREATE INDEX assets_count_lines_asset_id_ix ON assets_count_lines (company_id, asset_id);
CREATE INDEX assets_count_lines_expected_location_id_ix ON assets_count_lines (company_id, expected_location_id);

-- Sayımda okutulan etiket tek kartı gösterir
CREATE UNIQUE INDEX assets_assets_barcode_uq ON assets_assets (company_id, barcode) WHERE barcode <> '';
-- Binek otomobilde ilk yıl kıst zorunludur; bugüne kadar yalnızca ocakta kullanıma alınanlar işleniyordu.
UPDATE assets_assets SET prorata = 1 WHERE is_passenger_car = 1;
-- Önceki elden çıkarmalar kartın olaylarında görünsün
INSERT INTO assets_events (id, company_id, asset_id, type, happened_on, source_id, source_no, note, created_at)
  SELECT id, company_id, asset_id, 'disposal', disposed_on, id, number, '', updated_at FROM assets_disposals WHERE status = 'done';
