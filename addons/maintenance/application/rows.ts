/** Kuralların ortak kullandığı tablo satırları. Başka dosyaya bağlanmaz; döngüsel içe aktarmayı önler. */
export type EquipmentRow = {
  id: string
  company_id: string
  code: string
  name: string
  type_id: string | null
  parent_id: string | null
  location: string
  criticality: string
  team_id: string | null
  workcenter_id: string
  asset_id: string
  manufacturer: string
  model: string
  serial_no: string
  commissioned_on: string | null
  warranty_until: string | null
  down_reason: string
  notes: string
  status: string
  version: number
  created_at: string
  updated_at: string
}

export type MeterReadingRow = {
  id: string
  company_id: string
  meter_id: string
  read_on: string
  value: string
  replaced: number
  total_after: string | null
  note: string
  version: number
  created_at: string
  updated_at: string
}

export type PlanRow = {
  id: string
  company_id: string
  name: string
  equipment_id: string
  basis: string
  interval_count: number | null
  interval_unit: string | null
  next_due_on: string | null
  meter_id: string | null
  meter_interval: string | null
  next_due_meter: string | null
  checklist_id: string | null
  team_id: string | null
  technician_id: string | null
  priority: string
  estimated_minutes: number | null
  stops_equipment: number
  last_done_on: string | null
  last_done_meter: string | null
  notes: string
  status: string
  version: number
  created_at: string
  updated_at: string
}

export type RequestRow = {
  id: string
  company_id: string
  number: string
  equipment_id: string
  description: string
  equipment_stopped: number
  priority: string
  failure_code_id: string | null
  reported_by_id: string
  work_order_id: string | null
  reject_reason: string
  status: string
  version: number
  created_at: string
  updated_at: string
}

/** Ekipmanın durduğu aralık. Bir ekipmanın aynı anda tek açık duruşu vardır. */
export type DowntimeRow = {
  id: string
  company_id: string
  equipment_id: string
  /** breakdown: arıza · maintenance: planlı bakım */
  kind: string
  reason: string
  /** Duruşu bitirecek iş emri; elle işaretlemede boş */
  work_order_id: string | null
  started_at: string
  ended_at: string | null
}

/** Kontrol listesinin iş emri açılırken alınan kopyası ve cevabı */
export type WorkOrderCheckRow = {
  id: string
  company_id: string
  work_order_id: string
  sequence: number
  question: string
  kind: string
  mandatory: number
  unit: string
  min_value: string | null
  max_value: string | null
  answer: string
  note: string
  answered_by: string | null
  answered_at: string | null
}

export type WorkOrderPartRow = {
  id: string
  company_id: string
  work_order_id: string
  sequence: number
  /** Stok ürünü; stok dışı parçada boş */
  variant_id: string
  part_name: string
  planned_qty: string
  issued_qty: string
  /** Kullanılan miktarın maliyeti */
  value: string
  warehouse_id: string
  transfer_no: string
}

export type WorkOrderLaborRow = {
  id: string
  company_id: string
  work_order_id: string
  user_id: string
  worked_on: string
  minutes: number
  hourly_cost: string
  cost: string
  note: string
  created_at: string
}
