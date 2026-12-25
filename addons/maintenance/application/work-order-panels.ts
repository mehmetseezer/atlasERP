/**
 * Bakım iş emirleri: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/work-order-panels.ts, görünüm resources/views/work-orders/_panel.edge içindedir.
 */
import { defineQuery, InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { WorkOrderMachine, WorkOrderTypeOptions, WorkOrderPriorityOptions } from '../contracts/index.ts'
import { visibleWorkOrder } from './access.ts'
import type { MaintenanceTables } from './tables.ts'
import { toWorkOrder } from './work-order-row.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { equipmentId: 'equipment_id', planId: 'plan_id' } as const
type PanelField = keyof typeof COLUMNS
export interface WorkOrderPanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: maintenance.work-order.read */
export const FindWorkOrdersForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, WorkOrderPanelRow[]>(
  'maintenance.find-work-orders-for-panel.v1'
)

/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function workOrderPanelQueryHandlers(t: MaintenanceTables) {
  const table = t.workOrders
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, WorkOrderPanelRow[]> = {
    query: FindWorkOrdersForPanel,
    access: { permission: 'maintenance.work-order.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(equipmentId|planId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input, ctx) {
      const found = ((await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']] })).filter(await visibleWorkOrder(ctx, t))).slice(0, LIMIT)
      return (found).map(toWorkOrder).map((d) => ({
        id: d.id,
        cells: [d.number, d.subject, WorkOrderTypeOptions.find((o) => o.value === d.type)?.label ?? '', WorkOrderPriorityOptions.find((o) => o.value === d.priority)?.label ?? '', WorkOrderMachine.states.find((s) => s.id === d.status)?.label ?? d.status],
      }))
    },
  }
  return [rows]
}
