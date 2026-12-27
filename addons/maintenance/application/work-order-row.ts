/** Bakım iş emri satırı: kolonlar, DTO dönüşümü ve numara serisi. Kaydı açan ve değiştiren bütün kurallar kullanır. */
import { translated } from '@atlas/kernel'
import { auditDiff } from '@atlas/sdk'
import type { WorkOrderDto, WorkOrderPriority, WorkOrderStatus, WorkOrderType } from '../contracts/index.ts'

export type WorkOrderRow = {
  id: string
  company_id: string
  number: string
  subject: string
  equipment_id: string
  type: string
  priority: string
  failure_code_id: string | null
  team_id: string | null
  technician_id: string | null
  planned_start: string | null
  planned_end: string | null
  estimated_minutes: number | null
  checklist_id: string | null
  stops_equipment: number
  description: string
  plan_id: string | null
  due_on: string | null
  source_id: string | null
  actual_start: string | null
  actual_end: string | null
  downtime_minutes: number | null
  labor_minutes: number | null
  labor_cost: string | null
  parts_cost: string | null
  root_cause: string
  resolution: string
  status: string
  version: number
  created_at: string
  updated_at: string
}

export const RESOURCE = 'maintenance.work-order'
/** Numara serisi; biçimi şirket bazında "Numara serileri" ekranından değişir. */
export const WorkOrderSequence = translated({
  code: RESOURCE,
  pattern: 'BIE-{YYYY}-{SEQ:5}',
  reset: 'yearly',
  label: 'Bakım iş emri',
} as const)

export function toWorkOrder(r: WorkOrderRow): WorkOrderDto {
  return {
    id: r.id,
    number: r.number,
    subject: r.subject,
    equipmentId: r.equipment_id,
    type: r.type as WorkOrderType,
    priority: r.priority as WorkOrderPriority,
    failureCodeId: r.failure_code_id,
    teamId: r.team_id,
    technicianId: r.technician_id,
    plannedStart: r.planned_start,
    plannedEnd: r.planned_end,
    estimatedMinutes: r.estimated_minutes,
    checklistId: r.checklist_id,
    stopsEquipment: r.stops_equipment === 1,
    description: r.description,
    planId: r.plan_id,
    dueOn: r.due_on,
    sourceId: r.source_id,
    actualStart: r.actual_start,
    actualEnd: r.actual_end,
    downtimeMinutes: r.downtime_minutes,
    laborMinutes: r.labor_minutes,
    laborCost: r.labor_cost,
    partsCost: r.parts_cost,
    rootCause: r.root_cause,
    resolution: r.resolution,
    status: r.status as WorkOrderStatus,
    version: r.version,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
  }
}

/** Geçmişte görünen alan farkı */
export const workOrderChanges = (before: WorkOrderRow, after: WorkOrderRow) =>
  auditDiff({ ...toWorkOrder(before) }, { ...toWorkOrder(after) }, ['subject', 'equipmentId', 'type', 'priority', 'failureCodeId', 'teamId', 'technicianId', 'plannedStart', 'plannedEnd', 'estimatedMinutes', 'checklistId', 'stopsEquipment', 'description', 'planId', 'dueOn', 'sourceId', 'actualStart', 'actualEnd', 'downtimeMinutes', 'laborMinutes', 'laborCost', 'partsCost', 'rootCause', 'resolution', 'status'])
