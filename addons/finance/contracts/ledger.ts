/** Cari hareket sözleşmeleri (Modül Kitapçığı finance, "Sözleşmeler" ve iş kuralları 7, 11). */
import { defineQuery } from '@atlas/sdk'

export type LedgerDocTypeDto = 'invoice' | 'invoice_cancel' | 'payment' | 'payment_cancel' | 'opening'

export interface PartnerBalanceDto {
  readonly partnerId: string
  readonly date: string
  /** Yerel para (TRY): borç − alacak. Pozitifse cari borçlu (alacağımız), negatifse alacaklı. */
  readonly balance: string
  /** Vadesi geçmiş açık tutar (yerel) */
  readonly overdue: string
  readonly currencies: ReadonlyArray<{ readonly currencyCode: string; readonly balance: string }>
}

export interface PartnerExposureDto {
  readonly partnerId: string
  /** Açık bakiye (yerel, alacağımız pozitif) */
  readonly openBalance: string
  /** Risk sayılan müşteri çekleri (çek/senet v1.1 diliminde; şimdilik 0) */
  readonly cheques: string
  readonly total: string
}

export interface LedgerEntryDto {
  readonly id: string
  readonly date: string
  readonly dueDate: string
  readonly docType: LedgerDocTypeDto
  readonly docId: string
  readonly docNo: string
  readonly description: string
  readonly debit: string
  readonly credit: string
  readonly currencyCode: string
  readonly amountCurrency: string
  readonly rate: string
  /** Yürüyen bakiye (yerel) */
  readonly balance: string
}

/** Kapatma bağı: borç ve alacak hareketi */
export interface SettlementDto {
  readonly id: string
  readonly date: string
  readonly auto: boolean
  readonly currencyCode: string
  readonly amount: string
  /** Yerel kur farkı; yalnızca hesaplanır, cariye yazılmaz (kur farkı faturası v1.1) */
  readonly fxDiff: string
  readonly debit: { readonly docType: string; readonly docId: string; readonly docNo: string }
  readonly credit: { readonly docType: string; readonly docId: string; readonly docNo: string }
}

export interface PartnerStatementDto {
  readonly partnerId: string
  readonly partnerCode: string
  readonly partnerName: string
  readonly from: string
  readonly to: string
  readonly opening: string
  readonly closing: string
  readonly debitTotal: string
  readonly creditTotal: string
  readonly entries: readonly LedgerEntryDto[]
}

export interface PartnerBalanceRowDto {
  readonly partnerId: string
  readonly partnerCode: string
  readonly partnerName: string
  readonly debit: string
  readonly credit: string
  readonly balance: string
  readonly overdue: string
  readonly lastDate: string
}

export const GetPartnerBalance = defineQuery<{ readonly partnerId: string; readonly date?: string }, PartnerBalanceDto>(
  'finance.get-partner-balance.v1'
)
/** Sales kredi kontrolü (sales iş kuralı 5): açık bakiye + risk sayılan çekler. */
export const GetPartnerExposure = defineQuery<{ readonly partnerId: string }, PartnerExposureDto>(
  'finance.get-partner-exposure.v1'
)
export const ListPartnerBalances = defineQuery<Record<string, never>, PartnerBalanceRowDto[]>(
  'finance.list-partner-balances.v1'
)
export const GetPartnerStatement = defineQuery<
  { readonly partnerId: string; readonly from?: string; readonly to?: string },
  PartnerStatementDto
>('finance.get-partner-statement.v1')
