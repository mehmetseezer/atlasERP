/** İş emrinin malzeme, operasyon ve bildirim satırları (infrastructure/migrations/0006_production.sql). */
export type WoMaterialRow = {
  id: string
  company_id: string
  work_order_id: string
  sequence: number
  variant_id: string
  uom_code: string
  operation_no: number | null
  is_stocked: number
  qty_required: string
  qty_reserved: string
  qty_consumed: string
  value_consumed: string
  qty_shipping: string
  qty_at_vendor: string
}
export type WoOperationRow = {
  id: string
  company_id: string
  work_order_id: string
  sequence: number
  name: string
  workcenter_id: string
  setup_minutes: string
  run_minutes: string
  efficiency: string
  cost_per_hour: string
  quality_check: number
  status: string
  qty_done: string
  qty_scrap: string
  duration_minutes: string
  running_since: string | null
  started_at: string | null
  finished_at: string | null
  operator_user_id: string | null
  operator_id: string | null
  /** Doluysa fason (ADR-0020) */
  supplier_id: string | null
  service_variant_id: string | null
  service_unit_cost: string
}
export type WoReportRow = {
  id: string
  company_id: string
  work_order_id: string
  date: string
  qty: string
  scrap: string
  lot_no: string
  transfer_no: string
  note: string
  user_id: string | null
  operator_id: string | null
  created_at: string
}
/** İş merkezinin arıza ya da bakım duruşu (0018_workcenter_downtimes.sql) */
export type DowntimeRow = {
  id: string
  company_id: string
  workcenter_id: string
  kind: string
  reason: string
  started_at: string
  ended_at: string | null
}
/** Planlama tahtasındaki karar (0015_op_plans.sql) */
export type OpPlanRow = {
  id: string
  company_id: string
  work_order_id: string
  sequence: number
  start_date: string | null
  workcenter_id: string | null
}
