/**
 * Arıza bildirimleri: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/request-panels.ts, görünüm resources/views/requests/_panel.edge içindedir.
 */
import { __ } from '@atlas/kernel'
import { defineQuery, InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { RequestMachine, RequestPriorityOptions } from '../contracts/index.ts'
import { visibleRequest } from './access.ts'
import type { MaintenanceTables } from './tables.ts'
import { toRequest } from './request.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { equipmentId: 'equipment_id', workOrderId: 'work_order_id' } as const
type PanelField = keyof typeof COLUMNS
export interface RequestPanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: maintenance.request.read */
export const FindRequestsForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, RequestPanelRow[]>(
  'maintenance.find-requests-for-panel.v1'
)

/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function requestPanelQueryHandlers(t: MaintenanceTables) {
  const table = t.requests
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, RequestPanelRow[]> = {
    query: FindRequestsForPanel,
    access: { permission: 'maintenance.request.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(equipmentId|workOrderId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input, ctx) {
      const found = ((await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']] })).filter(await visibleRequest(ctx, t))).slice(0, LIMIT)
      return (found).map(toRequest).map((d) => ({
        id: d.id,
        cells: [d.number, d.equipmentStopped ? __('Evet') : __('Hayır'), RequestPriorityOptions.find((o) => o.value === d.priority)?.label ?? '', d.rejectReason, RequestMachine.states.find((s) => s.id === d.status)?.label ?? d.status],
      }))
    },
  }
  return [rows]
}
