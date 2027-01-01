/**
 * Seferler: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/trip-panels.ts, görünüm resources/views/trips/_panel.edge içindedir.
 */
import { dateText, numberLocale } from '@atlas/kernel'
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { TripMachine, TripSourceOptions } from '../contracts/index.ts'
import { toTrip, type TripRow } from './trip.ts'
import { withTripTotals, type TripLineRow } from './trip-line.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { carrierId: 'carrier_id', carrierVehicleId: 'carrier_vehicle_id', vehicleId: 'vehicle_id' } as const
type PanelField = keyof typeof COLUMNS
export interface TripPanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: logistics.trip.read */
export const FindTripsForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, TripPanelRow[]>(
  'logistics.find-trips-for-panel.v1'
)

const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
const num = (v: string | null, digits: number) =>
  v === null ? '' : Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: digits, maximumFractionDigits: 4 })
/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function tripPanelQueryHandlers(table: ScopedTable<TripRow>, lines: ScopedTable<TripLineRow>) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, TripPanelRow[]> = {
    query: FindTripsForPanel,
    access: { permission: 'logistics.trip.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(carrierId|carrierVehicleId|vehicleId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input) {
      const found = await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']], limit: LIMIT })
      return (await withTripTotals(lines, found)).map(toTrip).map((d) => ({
        id: d.id,
        cells: [d.number, TripSourceOptions.find((o) => o.value === d.source)?.label ?? '', num(d.purchaseAmount, 2), dmy(d.departsOn), num(d.amountTotal, 2), TripMachine.states.find((s) => s.id === d.status)?.label ?? d.status],
      }))
    },
  }
  return [rows]
}
