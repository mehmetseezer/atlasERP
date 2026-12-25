/** İhtiyaç planlamasının tablo satırları ve dışa dönük biçimleri. */
import type { DemandKind, MrpDemandRefDto, MrpRequirementDto, MrpRunDto, MrpSuggestionDto, MrpSuggestionKind, MrpSuggestionStatus, MrpWarningDto, SupplyKind } from '../contracts/index.ts'

export type MrpRunRow = {
  id: string
  company_id: string
  number: string
  trigger_kind: string
  status: string
  run_at: string
  planned_on: string
  horizon_days: number
  freeze_days: number
  item_count: number
  produce_count: number
  buy_count: number
  action_count: number
  late_count: number
  /** JSON: MrpWarningDto[] */
  warnings: string
  warning_count: number
  user_id: string | null
}

export type MrpSuggestionRow = {
  id: string
  company_id: string
  run_id: string
  run_no: string
  kind: string
  variant_id: string
  warehouse_id: string
  qty: string
  needed_date: string
  start_date: string
  due_date: string
  delay_days: number
  level: number
  order_type: string
  order_id: string
  order_no: string
  order_date: string
  order_qty: string
  /** JSON: DemandRefs */
  demand_refs: string
  signature: string
  status: string
  result_type: string
  result_id: string
  result_no: string
  decided_by: string | null
  decided_at: string | null
  version: number
  created_at: string
  updated_at: string
}
export interface DemandRefs {
  readonly demands: readonly MrpDemandRefDto[]
  readonly roots: readonly MrpDemandRefDto[]
}

export type MrpRequirementRow = {
  id: string
  company_id: string
  run_id: string
  sequence: number
  variant_id: string
  warehouse_id: string
  demand_kind: string
  demand_type: string
  demand_id: string
  demand_no: string
  demand_date: string
  supply_kind: string
  supply_type: string
  supply_id: string
  supply_no: string
  supply_date: string
  qty: string
  delay_days: number
}

export const toRun = (r: MrpRunRow): MrpRunDto => ({
  id: r.id,
  number: r.number,
  trigger: r.trigger_kind as MrpRunDto['trigger'],
  status: r.status as MrpRunDto['status'],
  runAt: r.run_at,
  plannedOn: r.planned_on,
  horizonDays: r.horizon_days,
  freezeDays: r.freeze_days,
  itemCount: r.item_count,
  produceCount: r.produce_count,
  buyCount: r.buy_count,
  actionCount: r.action_count,
  lateCount: r.late_count,
  warnings: JSON.parse(r.warnings) as MrpWarningDto[],
  warningCount: r.warning_count,
})

export const toSuggestion = (r: MrpSuggestionRow): MrpSuggestionDto => ({
  id: r.id,
  runNo: r.run_no,
  kind: r.kind as MrpSuggestionKind,
  variantId: r.variant_id,
  warehouseId: r.warehouse_id,
  qty: r.qty,
  neededDate: r.needed_date,
  startDate: r.start_date,
  dueDate: r.due_date,
  delayDays: r.delay_days,
  level: r.level,
  order: r.order_id ? { type: r.order_type, id: r.order_id, no: r.order_no, date: r.order_date, qty: r.order_qty } : null,
  ...(JSON.parse(r.demand_refs) as DemandRefs),
  status: r.status as MrpSuggestionStatus,
  result: r.result_type ? { type: r.result_type, id: r.result_id, no: r.result_no } : null,
  version: r.version,
  createdAt: r.created_at,
  updatedAt: r.updated_at,
})

export const toRequirement = (r: MrpRequirementRow): MrpRequirementDto => ({
  demand: r.demand_kind ? { kind: r.demand_kind as DemandKind, type: r.demand_type, id: r.demand_id, no: r.demand_no, date: r.demand_date } : null,
  supply: r.supply_kind ? { kind: r.supply_kind as SupplyKind, type: r.supply_type, id: r.supply_id, no: r.supply_no, date: r.supply_date } : null,
  qty: r.qty,
  delayDays: r.delay_days,
})
