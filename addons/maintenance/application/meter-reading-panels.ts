/**
 * Sayaç okumaları: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/meter-reading-panels.ts, görünüm resources/views/meter-readings/_panel.edge içindedir.
 */
import { __, dateText, numberLocale } from '@atlas/kernel'
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { toMeterReading, type MeterReadingRow } from './meter-reading.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { meterId: 'meter_id' } as const
type PanelField = keyof typeof COLUMNS
export interface MeterReadingPanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: maintenance.meter-reading.read */
export const FindMeterReadingsForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, MeterReadingPanelRow[]>(
  'maintenance.find-meter-readings-for-panel.v1'
)

const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
const num = (v: string | null, digits: number) =>
  v === null ? '' : Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: digits, maximumFractionDigits: 4 })
/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function meterReadingPanelQueryHandlers(table: ScopedTable<MeterReadingRow>) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, MeterReadingPanelRow[]> = {
    query: FindMeterReadingsForPanel,
    access: { permission: 'maintenance.meter-reading.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(meterId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input) {
      const found = await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']], limit: LIMIT })
      return (found).map(toMeterReading).map((d) => ({
        id: d.id,
        cells: [dmy(d.readOn), num(d.value, 0), d.replaced ? __('Evet') : __('Hayır'), num(d.totalAfter, 0)],
      }))
    },
  }
  return [rows]
}
