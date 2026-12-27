/**
 * Servisler: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/service-panels.ts, görünüm resources/views/services/_panel.edge içindedir.
 */
import { dateText } from '@atlas/kernel'
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { toService, visibleService, type ServiceRow } from './service.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { vehicleId: 'vehicle_id' } as const
type PanelField = keyof typeof COLUMNS
export interface ServicePanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: fleet.service.read */
export const FindServicesForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, ServicePanelRow[]>(
  'fleet.find-services-for-panel.v1'
)

const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function servicePanelQueryHandlers(table: ScopedTable<ServiceRow>) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, ServicePanelRow[]> = {
    query: FindServicesForPanel,
    access: { permission: 'fleet.service.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(vehicleId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input, ctx) {
      const found = ((await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']] })).filter(await visibleService(ctx))).slice(0, LIMIT)
      return (found).map(toService).map((d) => ({
        id: d.id,
        cells: [d.number, dmy(d.doneOn), String(d.odometer ?? ''), d.vendorId],
      }))
    },
  }
  return [rows]
}
