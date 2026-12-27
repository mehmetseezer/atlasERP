/**
 * Yakıt kayıtları: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/fuel-log-panels.ts, görünüm resources/views/fuel-logs/_panel.edge içindedir.
 */
import { dateText, numberLocale } from '@atlas/kernel'
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { toFuelLog, visibleFuelLog, type FuelLogRow } from './fuel-log.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { vehicleId: 'vehicle_id', driverId: 'driver_id' } as const
type PanelField = keyof typeof COLUMNS
export interface FuelLogPanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: fleet.fuel-log.read */
export const FindFuelLogsForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, FuelLogPanelRow[]>(
  'fleet.find-fuel-logs-for-panel.v1'
)

const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
const num = (v: string | null, digits: number) =>
  v === null ? '' : Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: digits, maximumFractionDigits: 4 })
/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function fuelLogPanelQueryHandlers(table: ScopedTable<FuelLogRow>) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, FuelLogPanelRow[]> = {
    query: FindFuelLogsForPanel,
    access: { permission: 'fleet.fuel-log.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(vehicleId|driverId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input, ctx) {
      const found = ((await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']] })).filter(await visibleFuelLog(ctx))).slice(0, LIMIT)
      return (found).map(toFuelLog).map((d) => ({
        id: d.id,
        cells: [d.number, dmy(d.fueledOn), num(d.liters, 0), num(d.amount, 2)],
      }))
    },
  }
  return [rows]
}
