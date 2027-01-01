/**
 * Nakliyeci teklifleri: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/offer-panels.ts, görünüm resources/views/offers/_panel.edge içindedir.
 */
import { dateText, numberLocale } from '@atlas/kernel'
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { OfferMachine } from '../contracts/index.ts'
import { toOffer, type OfferRow } from './offer.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { orderId: 'order_id', carrierId: 'carrier_id' } as const
type PanelField = keyof typeof COLUMNS
export interface OfferPanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: logistics.offer.read */
export const FindOffersForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, OfferPanelRow[]>(
  'logistics.find-offers-for-panel.v1'
)

const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
const num = (v: string | null, digits: number) =>
  v === null ? '' : Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: digits, maximumFractionDigits: 4 })
/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function offerPanelQueryHandlers(table: ScopedTable<OfferRow>) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, OfferPanelRow[]> = {
    query: FindOffersForPanel,
    access: { permission: 'logistics.offer.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(orderId|carrierId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input) {
      const found = await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']], limit: LIMIT })
      return (found).map(toOffer).map((d) => ({
        id: d.id,
        cells: [d.number, num(d.amount, 2), d.plate, dmy(d.availableOn), OfferMachine.states.find((s) => s.id === d.status)?.label ?? d.status],
      }))
    },
  }
  return [rows]
}
