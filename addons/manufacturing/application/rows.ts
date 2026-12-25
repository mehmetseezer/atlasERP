/** Kural dosyalarının ortak okuduğu tablo satırları; ayrı dosyada olmaları dosyalar arası döngüyü önler. */
export type WorkcenterRow = {
  id: string
  company_id: string
  code: string
  name: string
  capacity_hours: string
  efficiency: string
  cost_per_hour: string
  /** five | six | seven: haftada kaç gün çalışır (pazartesiden başlayarak) */
  work_week: string
  /** Doluysa fason: operasyonu bu cari yapar */
  supplier_id: string | null
  /** Fasonda işin geri dönüş süresi */
  lead_days: number | null
  down_reason: string
  notes: string
  status: string
  version: number
  created_at: string
  updated_at: string
}

export type BomRow = {
  id: string
  company_id: string
  code: string
  variant_id: string
  revision: string
  kind: string
  qty: string
  routing_id: string | null
  valid_from: string | null
  valid_to: string | null
  is_default: number
  notes: string
  status: string
  version: number
  created_at: string
  updated_at: string
}

export type BomLineRow = {
  id: string
  company_id: string
  bom_id: string
  sequence: number
  variant_id: string
  qty: string
  uom_code: string
  scrap_percent: string
  operation_no: number | null
}

export type WorkOrderRow = {
  id: string
  company_id: string
  number: string
  variant_id: string
  bom_id: string
  routing_id: string | null
  qty_planned: string
  warehouse_id: string
  planned_start: string | null
  planned_end: string | null
  lot_no: string
  source: string
  source_id: string
  source_line_id: string
  source_no: string
  qty_produced: string | null
  qty_scrapped: string | null
  actual_start: string | null
  actual_end: string | null
  notes: string
  overhead_rate: string
  standard_unit_cost: string | null
  material_cost: string | null
  operation_cost: string | null
  overhead_cost: string | null
  subcontract_cost: string | null
  status: string
  version: number
  created_at: string
  updated_at: string
}
