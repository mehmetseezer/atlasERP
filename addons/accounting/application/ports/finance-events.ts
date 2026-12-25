/**
 * Muhasebenin finans olaylarından okuduğu alanlar (Mimari Kitapçık 4.4). Olayı çözen uygulama
 * infrastructure/adapters/finance.ts içindedir; biçimler finance sözleşmesinin alt kümesidir.
 */
export interface InvoiceDocument {
  readonly invoiceId: string
  readonly invoiceNo: string
  readonly type: string
  readonly partnerId: string
  readonly invoiceDate: string
  readonly currencyCode: string
  readonly rate: string
  readonly supplierInvoiceNo: string
  readonly totals: { readonly payable: string; readonly payableLocal: string }
  readonly taxes: ReadonlyArray<{
    readonly taxId: string
    readonly type: string
    readonly amount: string
    readonly withheldAmount: string
  }>
  readonly lines: ReadonlyArray<{
    readonly variantId: string | null
    readonly netAmount: string
    readonly taxAmount: string
    readonly accountRole: string
  }>
}

export interface PaymentDocument {
  readonly paymentId: string
  readonly paymentNo: string
  readonly direction: 'in' | 'out'
  readonly method: string
  readonly partnerId: string
  readonly date: string
  readonly cashboxId: string | null
  readonly bankAccountId: string | null
  readonly currencyCode: string
  readonly rate: string
  readonly amount: string
  readonly amountLocal: string
}

export interface CashEntryDocument {
  readonly entryId: string
  readonly entryNo: string
  readonly type: 'in' | 'out' | 'transfer'
  readonly date: string
  readonly cashboxId: string | null
  readonly bankAccountId: string | null
  readonly targetCashboxId: string | null
  readonly targetBankAccountId: string | null
  readonly bankAccountType?: string
  readonly targetBankAccountType?: string
  readonly currencyCode: string
  readonly rate: string
  readonly amount: string
  readonly amountLocal: string
  readonly description: string
}

export interface InstrumentSlipDocument {
  readonly slipId: string
  readonly slipNo: string
  readonly direction: 'received' | 'issued'
  readonly kind: 'cheque' | 'note'
  readonly type: string
  readonly date: string
  readonly cashboxId: string | null
  readonly bankAccountId: string | null
  readonly currencyCode: string
  readonly instruments: ReadonlyArray<{
    readonly serialNo: string
    readonly dueDate: string
    readonly fromState: string
    readonly toState: string
    readonly partnerId: string
    readonly endorsedToPartnerId: string | null
    readonly rate: string
    readonly amount: string
    readonly amountLocal: string
  }>
}

export interface SourceDocument {
  readonly type: 'invoice' | 'payment' | 'cash_entry' | 'instrument_slip'
  readonly id: string
  readonly no: string
  /** İptalde ters kaydın tarihi; olayda yoksa boş */
  readonly date: string
}

export type FinanceDocument = { readonly source: SourceDocument } & (
  | { readonly kind: 'invoice'; readonly payload: InvoiceDocument }
  | { readonly kind: 'payment'; readonly payload: PaymentDocument }
  | { readonly kind: 'cash_entry'; readonly payload: CashEntryDocument }
  | { readonly kind: 'instrument_slip'; readonly payload: InstrumentSlipDocument }
  | { readonly kind: 'cancelled'; readonly reason: string }
)

/** Olay içeriğini çözer; biçimi bozuksa hata verir. */
export type ReadFinanceEvent = (eventType: string, payload: unknown) => FinanceDocument
