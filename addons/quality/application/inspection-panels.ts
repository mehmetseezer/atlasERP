/**
 * Muayeneler: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/inspection-panels.ts, görünüm resources/views/inspections/_panel.edge içindedir.
 */
import { numberLocale } from '@atlas/kernel'
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { InspectionMachine } from '../contracts/index.ts'
import { toInspection } from './inspection.ts'
import type { InspectionRow } from './rows.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { planId: 'plan_id' } as const
type PanelField = keyof typeof COLUMNS
export interface InspectionPanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: quality.inspection.read */
export const FindInspectionsForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, InspectionPanelRow[]>(
  'quality.find-inspections-for-panel.v1'
)

const num = (v: string | null, digits: number) =>
  v === null ? '' : Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: digits, maximumFractionDigits: 4 })
/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function inspectionPanelQueryHandlers(table: ScopedTable<InspectionRow>) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, InspectionPanelRow[]> = {
    query: FindInspectionsForPanel,
    access: { permission: 'quality.inspection.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(planId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input) {
      const found = await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']], limit: LIMIT })
      return (found).map(toInspection).map((d) => ({
        id: d.id,
        cells: [d.number, d.lotNo, num(d.qtyReceived, 0), d.warehouseId, InspectionMachine.states.find((s) => s.id === d.status)?.label ?? d.status],
      }))
    },
  }
  return [rows]
}
