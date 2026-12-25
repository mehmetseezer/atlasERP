/**
 * Kasalar ve ÖKC: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/register-panels.ts, görünüm resources/views/registers/_panel.edge içindedir.
 */
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { toRegister, type RegisterRow } from './register.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { storeId: 'store_id' } as const
type PanelField = keyof typeof COLUMNS
export interface RegisterPanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: pos.register.read */
export const FindRegistersForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, RegisterPanelRow[]>(
  'pos.find-registers-for-panel.v1'
)

/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function registerPanelQueryHandlers(table: ScopedTable<RegisterRow>) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, RegisterPanelRow[]> = {
    query: FindRegistersForPanel,
    access: { permission: 'pos.register.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(storeId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input) {
      const found = await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']], limit: LIMIT })
      return (found).map(toRegister).map((d) => ({
        id: d.id,
        cells: [d.code, d.name, d.cashboxId, d.cardAccountId],
      }))
    },
  }
  return [rows]
}
