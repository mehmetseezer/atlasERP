/** Bakım iş emri açma: elle, plandan, arıza bildiriminden ve kontrol sonucundan aynı yolla. */
import type { HandlerContext } from '@atlas/sdk'
import { WorkOrderMachine, type WorkOrderPriority, type WorkOrderStatus, type WorkOrderType } from '../contracts/index.ts'
import { assertInUse } from './equipment-status.ts'
import type { MaintenanceDeps } from './rows.ts'
import { signalWorkOrder } from './work-order-signals.ts'
import { RESOURCE, toWorkOrder, WorkOrderSequence, type WorkOrderRow } from './work-order-row.ts'

export interface OrderSeed {
  readonly subject: string
  readonly equipmentId: string
  readonly type: WorkOrderType
  readonly priority: WorkOrderPriority
  readonly status?: WorkOrderStatus
  readonly failureCodeId?: string | null
  readonly teamId?: string | null
  readonly technicianId?: string | null
  readonly plannedStart?: string | null
  readonly plannedEnd?: string | null
  readonly estimatedMinutes?: number | null
  readonly checklistId?: string | null
  readonly stopsEquipment?: boolean
  readonly description?: string
  readonly planId?: string
  readonly dueOn?: string
  readonly sourceId?: string
  readonly parts?: ReadonlyArray<{ readonly variantId: string; readonly partName: string; readonly qty: string }>
}

/** Kontrol listesinin o günkü maddeleri iş emrine kopyalanır; liste sonradan değişse de iş emri değişmez. */
export async function copyChecklist(deps: MaintenanceDeps, ctx: HandlerContext, order: Pick<WorkOrderRow, 'id' | 'checklist_id'>): Promise<void> {
  await deps.t.workOrderChecks.delete({ work_order_id: order.id })
  if (!order.checklist_id) return
  for (const line of await deps.t.checklistLines.find({ checklist_id: order.checklist_id }, { orderBy: [['sequence', 'asc']] }))
    await deps.t.workOrderChecks.insert({
      id: ctx.newId(),
      company_id: ctx.companyId!,
      work_order_id: order.id,
      sequence: line.sequence,
      question: line.question,
      kind: line.kind,
      mandatory: line.mandatory,
      unit: line.unit,
      min_value: line.min_value,
      max_value: line.max_value,
      answer: '',
      note: '',
      answered_by: null,
      answered_at: null,
    })
}

export async function openWorkOrder(deps: MaintenanceDeps, ctx: HandlerContext, seed: OrderSeed): Promise<WorkOrderRow> {
  const equipment = await assertInUse(deps, seed.equipmentId)
  const now = ctx.now().toISOString()
  const row: WorkOrderRow = {
    id: ctx.newId(),
    company_id: ctx.companyId!,
    number: await ctx.sequences.next(WorkOrderSequence.code),
    subject: seed.subject.slice(0, 200),
    equipment_id: equipment.id,
    type: seed.type,
    priority: seed.priority,
    failure_code_id: seed.failureCodeId ?? null,
    team_id: seed.teamId ?? equipment.team_id,
    technician_id: seed.technicianId ?? null,
    planned_start: seed.plannedStart ?? null,
    planned_end: seed.plannedEnd ?? null,
    estimated_minutes: seed.estimatedMinutes ?? null,
    checklist_id: seed.checklistId ?? null,
    stops_equipment: (seed.stopsEquipment ?? true) ? 1 : 0,
    description: (seed.description ?? '').slice(0, 2000),
    plan_id: seed.planId ?? null,
    due_on: seed.dueOn ?? null,
    source_id: seed.sourceId ?? null,
    actual_start: null,
    actual_end: null,
    downtime_minutes: null,
    labor_minutes: null,
    labor_cost: null,
    parts_cost: null,
    root_cause: '',
    resolution: '',
    status: seed.status ?? WorkOrderMachine.initial,
    version: 1,
    created_at: now,
    updated_at: now,
  }
  await deps.t.workOrders.insert(row)
  await copyChecklist(deps, ctx, row)
  for (const [i, part] of (seed.parts ?? []).entries())
    await deps.t.workOrderParts.insert({
      id: ctx.newId(),
      company_id: ctx.companyId!,
      work_order_id: row.id,
      sequence: i + 1,
      variant_id: part.variantId,
      part_name: part.partName,
      planned_qty: part.qty,
      issued_qty: '0',
      value: '0.00',
      warehouse_id: '',
      transfer_no: '',
    })
  await signalWorkOrder(ctx, 'create', toWorkOrder(row))
  return row
}

/** Başka bir işlemin içinde açılan iş emrinin geçmişine nereden geldiği yazılır. */
export const noteOrigin = (ctx: HandlerContext, order: WorkOrderRow, text: string) => ctx.activity.note(RESOURCE, order.id, text)
