/**
 * Kasiyer yetkileri: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/cashier-panels.ts, görünüm resources/views/cashiers/_panel.edge içindedir.
 */
import { __, numberLocale } from '@atlas/kernel'
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { CashierRoleOptions } from '../contracts/index.ts'
import { toCashier, type CashierRow } from './cashier.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { storeId: 'store_id' } as const
type PanelField = keyof typeof COLUMNS
export interface CashierPanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: pos.cashier.read */
export const FindCashiersForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, CashierPanelRow[]>(
  'pos.find-cashiers-for-panel.v1'
)

const num = (v: string | null, digits: number) =>
  v === null ? '' : Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: digits, maximumFractionDigits: 4 })
/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function cashierPanelQueryHandlers(table: ScopedTable<CashierRow>) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, CashierPanelRow[]> = {
    query: FindCashiersForPanel,
    access: { permission: 'pos.cashier.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(storeId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input) {
      const found = await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']], limit: LIMIT })
      return (found).map(toCashier).map((d) => ({
        id: d.id,
        cells: [d.userName, CashierRoleOptions.find((o) => o.value === d.role)?.label ?? '', num(d.discountLimit, 0), d.hasPin ? __('Evet') : __('Hayır')],
      }))
    },
  }
  return [rows]
}
