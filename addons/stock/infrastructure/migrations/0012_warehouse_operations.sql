-- stock · Yoldaki mal, irsaliye bilgisi, depo sorumlusu, yeniden sayım ve düzeltme fişi (elle yazıldı, ADR-0077).
-- Mal kabulde tedarikçinin irsaliyesi
ALTER TABLE stock_transfers ADD COLUMN document_no TEXT NOT NULL DEFAULT '';
ALTER TABLE stock_transfers ADD COLUMN document_date TEXT;
-- Deponun bildirimlerini alan kullanıcı
ALTER TABLE stock_warehouses ADD COLUMN manager_user_id TEXT;
-- 1: depolar arası transferde mal karşı depo teslim alana kadar yoldadır. Açık emirler adım sayısını kendi taşır.
ALTER TABLE stock_settings ADD COLUMN transit_receipt INTEGER NOT NULL DEFAULT 1;
-- Ölçek 2; boş değilse bu tutarı aşan düzeltme fişini açan kişi onaylayamaz
ALTER TABLE stock_settings ADD COLUMN adjustment_limit TEXT NOT NULL DEFAULT '';
-- 1: incelemede yeniden saydırılan satır
ALTER TABLE stock_count_lines ADD COLUMN recount INTEGER NOT NULL DEFAULT 0;

CREATE TABLE stock_adjustments (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  number TEXT NOT NULL,
  warehouse_id TEXT NOT NULL,
  -- damaged | expired | sample | lost | found
  reason TEXT NOT NULL,
  date TEXT NOT NULL,
  -- draft | submitted | done | cancelled
  status TEXT NOT NULL,
  notes TEXT NOT NULL DEFAULT '',
  -- Onaylayanın geri gönderme gerekçesi
  return_note TEXT NOT NULL DEFAULT '',
  created_by TEXT,
  approved_by TEXT,
  done_at TEXT,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX stock_adjustments_number_uq ON stock_adjustments (company_id, number);
CREATE INDEX stock_adjustments_status ON stock_adjustments (company_id, status);

CREATE TABLE stock_adjustment_lines (
  id TEXT PRIMARY KEY,
  company_id TEXT NOT NULL,
  adjustment_id TEXT NOT NULL,
  sequence INTEGER NOT NULL,
  variant_id TEXT NOT NULL,
  location_id TEXT NOT NULL,
  lot_id TEXT,
  -- Malın sahibi cari; boşsa şirketin malı
  owner_id TEXT,
  -- Stok biriminde
  qty TEXT NOT NULL,
  -- Onayda hareketin değeri (ölçek 2)
  value TEXT NOT NULL DEFAULT '0.00'
);
CREATE INDEX stock_adjustment_lines_doc ON stock_adjustment_lines (company_id, adjustment_id);
