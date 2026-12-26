/**
 * Amortismanın birlikte kullandığı satır tipleri. Kart, çalıştırma ve elden çıkarma aynı tabloyu işler; tipler burada
 * durunca dosyalar birbirini döngüyle import etmez.
 */
import type { ScopedTable } from '@atlas/sdk'
import type { AssetClassRow } from './asset-class.ts'
import type { SettingsRow } from './settings.ts'

export type AssetRow = {
  id: string
  company_id: string
  code: string
  name: string
  class_id: string
  acquisition_date: string
  in_service_date: string | null
  acquisition_cost: string
  salvage_value: string | null
  /** Değer artışı ve yeniden değerlemeden gelen bedel farkı */
  cost_adjustment: string | null
  /** Yeniden değerlemede birikmiş amortismana eklenen fark */
  accumulated_adjustment: string | null
  useful_life_months: number | null
  method: string | null
  is_passenger_car: number
  prorata: number
  location_id: string | null
  custodian_user_id: string | null
  cost_center: string
  serial_no: string
  barcode: string
  vendor_bill_id: string | null
  warranty_until: string | null
  notes: string
  status: string
  version: number
  created_at: string
  updated_at: string
}

export type DepreciationRunRow = {
  id: string
  company_id: string
  number: string
  period: string
  total: string | null
  notes: string
  status: string
  version: number
  created_at: string
  updated_at: string
}

export type DepreciationLineRow = {
  id: string
  company_id: string
  asset_id: string
  period: string
  amount: string
  accumulated: string
  book_value: string
  status: string
  run_id: string | null
  disposal_id: string | null
}

/** Kıymetin başına gelenler: değer artışı, yeniden değerleme, transfer, elden çıkarma */
export type AssetEventRow = {
  id: string
  company_id: string
  asset_id: string
  type: string
  happened_on: string
  /** Kaynak belge */
  source_id: string
  source_no: string
  cost_delta: string | null
  accumulated_delta: string | null
  /** Yeniden değerlemeden önceki tutarlar */
  cost_before: string | null
  accumulated_before: string | null
  /** Yeniden değerleme oranı (%) */
  rate: string | null
  from_location_id: string | null
  to_location_id: string | null
  from_custodian_id: string | null
  to_custodian_id: string | null
  from_cost_center: string
  to_cost_center: string
  note: string
  created_at: string
}

/** Amortisman tablosunu planlayan ve kesinleştiren işlerin tabloları */
export interface ScheduleTables {
  readonly classes: ScopedTable<AssetClassRow>
  readonly assets: ScopedTable<AssetRow>
  readonly depreciationLines: ScopedTable<DepreciationLineRow>
  readonly events: ScopedTable<AssetEventRow>
  readonly settings: ScopedTable<SettingsRow>
}
