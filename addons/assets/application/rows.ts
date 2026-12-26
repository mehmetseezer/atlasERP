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
  useful_life_months: number | null
  method: string | null
  is_passenger_car: number
  location_id: string | null
  custodian_user_id: string | null
  cost_center: string
  serial_no: string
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

/** Amortisman tablosunu planlayan ve kesinleştiren işlerin tabloları */
export interface ScheduleTables {
  readonly classes: ScopedTable<AssetClassRow>
  readonly assets: ScopedTable<AssetRow>
  readonly depreciationLines: ScopedTable<DepreciationLineRow>
  readonly settings: ScopedTable<SettingsRow>
}
