/**
 * Km okumaları: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/odometer-log-panels.ts, görünüm resources/views/odometer-logs/_panel.edge içindedir.
 */
import { __ } from '@atlas/kernel'
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { toOdometerLog, visibleOdometerLog, type OdometerLogRow } from './odometer-log.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { vehicleId: 'vehicle_id' } as const
type PanelField = keyof typeof COLUMNS
export interface OdometerLogPanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: fleet.odometer-log.read */
export const FindOdometerLogsForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, OdometerLogPanelRow[]>(
  'fleet.find-odometer-logs-for-panel.v1'
)

const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')
/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function odometerLogPanelQueryHandlers(table: ScopedTable<OdometerLogRow>) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, OdometerLogPanelRow[]> = {
    query: FindOdometerLogsForPanel,
    access: { permission: 'fleet.odometer-log.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(vehicleId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input, ctx) {
      const found = ((await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']] })).filter(await visibleOdometerLog(ctx))).slice(0, LIMIT)
      return (found).map(toOdometerLog).map((d) => ({
        id: d.id,
        cells: [dmy(d.readOn), String(d.value ?? ''), d.replaced ? __('Evet') : __('Hayır'), String(d.totalKm ?? '')],
      }))
    },
  }
  return [rows]
}
