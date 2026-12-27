/**
 * Hasar ve cezalar: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/incident-panels.ts, görünüm resources/views/incidents/_panel.edge içindedir.
 */
import { dateText, numberLocale } from '@atlas/kernel'
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { IncidentTypeOptions } from '../contracts/index.ts'
import { toIncident, visibleIncident, type IncidentRow } from './incident.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { vehicleId: 'vehicle_id', driverId: 'driver_id' } as const
type PanelField = keyof typeof COLUMNS
export interface IncidentPanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: fleet.incident.read */
export const FindIncidentsForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, IncidentPanelRow[]>(
  'fleet.find-incidents-for-panel.v1'
)

const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
const num = (v: string | null, digits: number) =>
  v === null ? '' : Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: digits, maximumFractionDigits: 4 })
/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function incidentPanelQueryHandlers(table: ScopedTable<IncidentRow>) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, IncidentPanelRow[]> = {
    query: FindIncidentsForPanel,
    access: { permission: 'fleet.incident.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(vehicleId|driverId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input, ctx) {
      const found = ((await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']] })).filter(await visibleIncident(ctx))).slice(0, LIMIT)
      return (found).map(toIncident).map((d) => ({
        id: d.id,
        cells: [d.number, IncidentTypeOptions.find((o) => o.value === d.type)?.label ?? '', dmy(d.occurredOn), num(d.amount, 2)],
      }))
    },
  }
  return [rows]
}
