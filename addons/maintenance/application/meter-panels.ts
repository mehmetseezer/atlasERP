/**
 * Sayaçlar: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/meter-panels.ts, görünüm resources/views/meters/_panel.edge içindedir.
 */
import { numberLocale } from '@atlas/kernel'
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { MeterUnitOptions } from '../contracts/index.ts'
import { toMeter, type MeterRow } from './meter.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { equipmentId: 'equipment_id' } as const
type PanelField = keyof typeof COLUMNS
export interface MeterPanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: maintenance.meter.read */
export const FindMetersForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, MeterPanelRow[]>(
  'maintenance.find-meters-for-panel.v1'
)

const num = (v: string | null, digits: number) =>
  v === null ? '' : Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: digits, maximumFractionDigits: 4 })
/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function meterPanelQueryHandlers(table: ScopedTable<MeterRow>) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, MeterPanelRow[]> = {
    query: FindMetersForPanel,
    access: { permission: 'maintenance.meter.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(equipmentId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input) {
      const found = await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']], limit: LIMIT })
      return (found).map(toMeter).map((d) => ({
        id: d.id,
        cells: [d.name, MeterUnitOptions.find((o) => o.value === d.unit)?.label ?? '', num(d.currentValue, 0), num(d.totalValue, 0)],
      }))
    },
  }
  return [rows]
}
