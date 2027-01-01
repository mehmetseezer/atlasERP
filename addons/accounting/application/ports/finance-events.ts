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
  /** Yalnızca kur farkı faturasında: farkın yazıldığı cari hesabı */
  readonly partnerRole?: 'customer' | 'supplier'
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

export interface FxDifferenceDocument {
  readonly differenceId: string
  readonly differenceNo: string
  readonly date: string
  readonly partnerId: string
  readonly partnerRole: 'customer' | 'supplier'
  readonly currencyCode: string
  readonly amount: string
  readonly description: string
}

export interface FxRevaluationDocument {
  readonly revaluationId: string
  readonly revaluationNo: string
  readonly date: string
  readonly currencyCode: string
  readonly rate: string
  readonly reversal: boolean
  readonly lines: ReadonlyArray<{
    readonly kind: 'customer' | 'supplier' | 'cashbox' | 'bank'
    readonly refId: string
    readonly bankAccountType: string
    readonly difference: string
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
  readonly requestedBy?: string
  readonly settles?: ReadonlyArray<{ readonly sourceType: string; readonly amount: string }>
  readonly purpose?: string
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
