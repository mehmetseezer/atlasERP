/** Kasa kurallarının başka modüllerden beklediği işler; infrastructure/adapters/services.ts bağlar. */
import type { BuyerInput, CatalogItemDto } from '../contracts/index.ts'
import type { PosTables } from './tables.ts'

export interface Choice {
  readonly value: string
  readonly label: string
}
export interface PricedItem {
  readonly variantId: string
  readonly code: string
  readonly name: string
  readonly tracked: boolean
  readonly uomCode: string
  /** KDV dahil, 2 basamak */
  readonly unitPrice: string
  readonly taxId: string
  readonly taxRate: string
}
export interface StockOrder {
  readonly source: { readonly type: 'pos.receipt' | 'pos.shift'; readonly id: string; readonly no: string }
  readonly warehouseId: string
  readonly partnerId: string
  readonly date: string
  readonly allowNegative: boolean
  /** false: mal kasada verildi ama stok kaydı depoda tamamlanacak */
  readonly complete: boolean
  readonly lines: ReadonlyArray<{ readonly id: string; readonly variantId: string; readonly qty: string; readonly uomCode: string; readonly lots?: ReadonlyArray<{ code: string; qty: string }> }>
}
export interface RetailDocument {
  readonly receiptId: string
  readonly number: string
  readonly partnerId: string
  readonly date: string
  readonly buyer?: BuyerInput
  readonly lines: ReadonlyArray<{
    readonly code: string
    readonly name: string
    readonly qty: string
    readonly uomCode: string
    readonly discountRate: string
    readonly taxRate: string
    readonly net: string
    readonly tax: string
  }>
}
export interface ShiftInvoice {
  readonly shiftId: string
  readonly number: string
  readonly partnerId: string
  readonly date: string
  readonly isReturn: boolean
  readonly lines: ReadonlyArray<{ readonly description: string; readonly net: string; readonly taxId: string }>
}
export interface MoneyMove {
  readonly direction: 'in' | 'out'
  readonly amount: string
  readonly date: string
  readonly cashboxId?: string
  readonly bankAccountId?: string
}
export interface PosServices {
  /** Satılabilir ürünün mağaza listesindeki KDV dahil fiyatı; satılamıyorsa ValidationError */
  price(item: { readonly variantId: string; readonly uomCode: string; readonly qty: string }, pricelistId: string, date: string): Promise<PricedItem>
  catalog(pricelistId: string, date: string): Promise<CatalogItemDto[]>
  pricelistCurrency(id: string): Promise<string>
  findPartners(search: string): Promise<Choice[]>
  /** Görme izni yoksa boş */
  partnerName(id: string): Promise<string>
  userName(id: string): Promise<string>
  /** Teslimin seri ve lotları, satır kimliğiyle */
  deliver(order: StockOrder): Promise<ReadonlyMap<string, ReadonlyArray<{ code: string; qty: string }>>>
  takeBack(order: StockOrder): Promise<void>
  /** İptal edilen satışın teslimini geri alır: açık emir iptal edilir, tamamlanan mal geri girer. */
  undoDelivery(order: StockOrder): Promise<void>
  /** edocument kurulu değilse undefined */
  earchive(): { issue(document: RetailDocument): Promise<string>; cancel(receiptId: string, reason: string): Promise<void> } | undefined
  cashboxes(): Promise<Choice[]>
  cardAccounts(): Promise<Choice[]>
  /** Taslak açar, istenirse kesinleştirir; faturanın kimliğini döner */
  invoice(invoice: ShiftInvoice, post: boolean): Promise<string>
  payment(move: MoneyMove & { readonly partnerId: string; readonly shiftId: string; readonly number: string }): Promise<void>
  cashEntry(move: MoneyMove & { readonly description: string; readonly purpose?: 'cash_shortage' | 'cash_surplus' }): Promise<void>
}
export interface PosDeps {
  readonly t: PosTables
  readonly s: PosServices
}

/** Yalnızca sistem: arka plan işi */
export const RECORD = { permission: 'pos.shift.record' } as const
export const SELL = { permission: 'pos.terminal.sell' } as const
/** Bu tutar ve üstünde fatura zorunludur (VUK 232; KDV dahil) */
export const INVOICE_LIMIT_PARAMETER = 'pos.invoice-limit'
export const RECEIPT_RESOURCE = 'pos.receipt'
export const SHIFT_RESOURCE = 'pos.shift'
