/**
 * Uygunsuzluklar: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/ncr-panels.ts, görünüm resources/views/ncrs/_panel.edge içindedir.
 */
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { NcrMachine, NcrSourceTypeOptions } from '../contracts/index.ts'
import { toNcr } from './ncr.ts'
import type { NcrRow } from './rows.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { inspectionId: 'inspection_id', capaId: 'capa_id' } as const
type PanelField = keyof typeof COLUMNS
export interface NcrPanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: quality.ncr.read */
export const FindNcrsForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, NcrPanelRow[]>(
  'quality.find-ncrs-for-panel.v1'
)

/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function ncrPanelQueryHandlers(table: ScopedTable<NcrRow>) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, NcrPanelRow[]> = {
    query: FindNcrsForPanel,
    access: { permission: 'quality.ncr.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(inspectionId|capaId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input) {
      const found = await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']], limit: LIMIT })
      return (found).map(toNcr).map((d) => ({
        id: d.id,
        cells: [d.number, d.subject, NcrSourceTypeOptions.find((o) => o.value === d.sourceType)?.label ?? '', d.sourceRef, NcrMachine.states.find((s) => s.id === d.status)?.label ?? d.status],
      }))
    },
  }
  return [rows]
}
