/**
 * Fişler: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/receipt-panels.ts, görünüm resources/views/receipts/_panel.edge içindedir.
 */
import { dateText } from '@atlas/kernel'
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { ReceiptKindOptions, ReceiptStatusOptions } from '../contracts/index.ts'
import { toReceipt, visibleReceipt, type ReceiptTeams, type ReceiptRow } from './receipt.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { partnerId: 'partner_id' } as const
type PanelField = keyof typeof COLUMNS
export interface ReceiptPanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: pos.receipt.read */
export const FindReceiptsForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, ReceiptPanelRow[]>(
  'pos.find-receipts-for-panel.v1'
)

const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function receiptPanelQueryHandlers(table: ScopedTable<ReceiptRow>, teams: ReceiptTeams) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, ReceiptPanelRow[]> = {
    query: FindReceiptsForPanel,
    access: { permission: 'pos.receipt.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(partnerId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input, ctx) {
      const found = ((await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']] })).filter(await visibleReceipt(ctx, teams))).slice(0, LIMIT)
      return (found).map(toReceipt).map((d) => ({
        id: d.id,
        cells: [d.number, ReceiptKindOptions.find((o) => o.value === d.kind)?.label ?? '', ReceiptStatusOptions.find((o) => o.value === d.status)?.label ?? '', dmy(d.soldOn)],
      }))
    },
  }
  return [rows]
}
