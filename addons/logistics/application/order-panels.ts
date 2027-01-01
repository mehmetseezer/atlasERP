/**
 * Taşıma işleri: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/order-panels.ts, görünüm resources/views/orders/_panel.edge içindedir.
 */
import { numberLocale } from '@atlas/kernel'
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { OrderMachine } from '../contracts/index.ts'
import { toOrder, type OrderRow } from './order.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { customerId: 'customer_id', tripId: 'trip_id' } as const
type PanelField = keyof typeof COLUMNS
export interface OrderPanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: logistics.order.read */
export const FindOrdersForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, OrderPanelRow[]>(
  'logistics.find-orders-for-panel.v1'
)

const num = (v: string | null, digits: number) =>
  v === null ? '' : Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: digits, maximumFractionDigits: 4 })
/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function orderPanelQueryHandlers(table: ScopedTable<OrderRow>) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, OrderPanelRow[]> = {
    query: FindOrdersForPanel,
    access: { permission: 'logistics.order.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(customerId|tripId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input) {
      const found = await table.find({ [COLUMNS[input.field]]: input.value, ...(input.field === 'customerId' ? { parent_id: null } : {}) }, { orderBy: [['created_at', 'desc']], limit: LIMIT })
      return (found).map(toOrder).map((d) => ({
        id: d.id,
        cells: [d.number, d.customerRef, num(d.saleAmount, 2), d.loadPlace, OrderMachine.states.find((s) => s.id === d.status)?.label ?? d.status],
      }))
    },
  }
  return [rows]
}
