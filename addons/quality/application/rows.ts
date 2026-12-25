/** Kuralların ortak kullandığı tablo satırları. Başka dosyaya bağlanmaz; döngüsel içe aktarmayı önler. */

export type InstrumentRow = {
  id: string
  company_id: string
  code: string
  name: string
  serial_no: string
  location: string
  interval_days: number
  calibrated_on: string | null
  certificate_no: string
  next_due_on: string | null
  responsible_id: string | null
  active: number
  version: number
  created_at: string
  updated_at: string
}

export type PlanRow = {
  id: string
  company_id: string
  code: string
  name: string
  trigger: string
  product_id: string | null
  category_id: string | null
  supplier_id: string | null
  workcenter_id: string
  sampling: string
  sample_value: string | null
  aql_table_id: string | null
  blocks_shipment: number
  inspector_id: string | null
  reject_notify_id: string | null
  certificate_no: string
  notes: string
  active: number
  version: number
  created_at: string
  updated_at: string
}

export type PlanLineRow = {
  id: string
  company_id: string
  plan_id: string
  sequence: number
  name: string
  kind: string
  unit: string
  nominal: string | null
  lower_limit: string | null
  upper_limit: string | null
  choices: string
  accepted: string
  critical: number
}

export type AqlTableRow = {
  id: string
  company_id: string
  code: string
  name: string
  notes: string
  active: number
  version: number
  created_at: string
  updated_at: string
}

export type AqlTableLineRow = {
  id: string
  company_id: string
  aql_table_id: string
  sequence: number
  lot_from: number
  lot_to: number | null
  sample_size: number
  accept_number: number
}

export type InspectionRow = {
  id: string
  company_id: string
  number: string
  plan_id: string
  variant_id: string
  lot_no: string
  qty_received: string
  supplier_id: string | null
  warehouse_id: string
  inspector_id: string | null
  notes: string
  trigger: string | null
  source_type: string
  source_id: string
  source_no: string
  blocks_shipment: number
  held: number
  serials: string
  sample_size: number | null
  accept_number: number | null
  qty_accepted: string | null
  qty_rejected: string | null
  rejected_serials: string
  decided_on: string | null
  decision_note: string
  status: string
  version: number
  created_at: string
  updated_at: string
}

export type CapaRow = {
  id: string
  company_id: string
  number: string
  subject: string
  type: string
  owner_id: string
  due_on: string | null
  problem: string
  analysis_method: string
  why1: string
  why2: string
  why3: string
  why4: string
  why5: string
  cause_people: string
  cause_method: string
  cause_machine: string
  cause_material: string
  cause_measurement: string
  cause_environment: string
  root_cause: string
  check_on: string | null
  effective: string | null
  check_note: string
  closed_on: string | null
  status: string
  version: number
  created_at: string
  updated_at: string
}

export type CapaActionRow = {
  id: string
  company_id: string
  subject: string
  capa_id: string
  owner_id: string
  due_on: string
  notes: string
  done_on: string | null
  evidence: string
  status: string
  version: number
  created_at: string
  updated_at: string
}

export type NcrRow = {
  id: string
  company_id: string
  number: string
  subject: string
  source_type: string
  source_ref: string
  type_id: string | null
  severity: string
  variant_id: string | null
  lot_no: string
  qty: string | null
  supplier_id: string | null
  customer_id: string | null
  responsible_id: string | null
  capa_id: string | null
  description: string
  inspection_id: string | null
  warehouse_id: string
  held: number
  serials: string
  disposition: string | null
  disposition_note: string
  cost: string | null
  closed_on: string | null
  status: string
  version: number
  created_at: string
  updated_at: string
}

/** Muayenede ölçülecek özellik: plan satırının muayene açıldığı andaki kopyası */
export type CharacteristicRow = {
  id: string
  company_id: string
  inspection_id: string
  sequence: number
  name: string
  kind: string
  unit: string
  nominal: string | null
  lower_limit: string | null
  upper_limit: string | null
  choices: string
  accepted: string
  critical: number
  instrument_id: string | null
}

export type ResultRow = {
  id: string
  company_id: string
  inspection_id: string
  characteristic_id: string
  sample_no: number
  value: string
  passed: number
  note: string
}
