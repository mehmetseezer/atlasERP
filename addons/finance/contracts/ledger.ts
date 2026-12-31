/** Cari hareket sözleşmeleri (Modül Kitapçığı finance, "Sözleşmeler" ve iş kuralları 7, 11). */
import { defineQuery } from '@atlas/sdk'

export type LedgerDocTypeDto = 'invoice' | 'invoice_cancel' | 'payment' | 'payment_cancel' | 'opening' | 'instrument' | 'instrument_return' | 'instrument_cancel' | 'fx_difference' | 'fx_difference_cancel'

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
  /** Risk sayılan alınan çek ve senetler (yerel): elimizdekiler ve vadesi gelmemiş ciro; ayarla kapatılırsa 0 */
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
  /** Yürüyen bakiye (ekstrenin para biriminde) */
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

export interface StatementCurrencyDto {
  readonly currencyCode: string
  readonly opening: string
  readonly debit: string
  readonly credit: string
  readonly closing: string
}

export interface PartnerStatementDto {
  readonly partnerId: string
  readonly partnerCode: string
  readonly partnerName: string
  readonly from: string
  readonly to: string
  /** Tutarların para birimi: süzülmemiş ekstrede yerel para, süzülmüşte seçilen para birimi */
  readonly currencyCode: string
  readonly opening: string
  readonly closing: string
  readonly debitTotal: string
  readonly creditTotal: string
  /** Para birimi bazında açılış ve kapanış, kendi tutarlarıyla (süzgeçten bağımsız) */
  readonly currencies: readonly StatementCurrencyDto[]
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
/** Satışçının gördüğü özet: risk kullanımı ve vadesi geçen tutar (yerel para); ekstre ve kalemler yoktur. */
export interface PartnerBalanceSummaryDto {
  readonly partnerId: string
  /** Açık bakiye + risk sayılan çekler */
  readonly exposure: string
  readonly overdue: string
}
/** İzin: finance.balance.read */
export const GetPartnerBalanceSummary = defineQuery<{ readonly partnerId: string }, PartnerBalanceSummaryDto>(
  'finance.get-partner-balance-summary.v1'
)
export const ListPartnerBalances = defineQuery<Record<string, never>, PartnerBalanceRowDto[]>(
  'finance.list-partner-balances.v1'
)
export const GetPartnerStatement = defineQuery<
  { readonly partnerId: string; readonly from?: string; readonly to?: string; readonly currencyCode?: string },
  PartnerStatementDto
>('finance.get-partner-statement.v1')

/** Yaşlandırma tutarları (yerel para). Gecikme günü vadeden sonraki günle başlar. */
export interface AgingAmountsDto {
  /** Vadesi gelmemiş (vadesi bugün olan dahil) */
  readonly notDue: string
  /** 1–30 gün gecikmiş */
  readonly d30: string
  readonly d60: string
  readonly d90: string
  /** 90 günden fazla */
  readonly over90: string
  readonly overdue: string
  /** Açık fatura toplamı: vadesi gelmemiş + gecikmiş */
  readonly total: string
  /** Düşülecek: faturaya bağlanmamış tahsilat/ödeme ve kapanmamış iade */
  readonly unapplied: string
  readonly net: string
}
export interface AgingRowDto extends AgingAmountsDto {
  readonly partnerId: string
  readonly partnerCode: string
  readonly partnerName: string
  /** En eski kalemin gecikme günü; gecikme yoksa 0 */
  readonly oldestDays: number
}
export interface AgingReportDto {
  readonly side: 'receivable' | 'payable'
  readonly asOf: string
  readonly rows: readonly AgingRowDto[]
  readonly totals: AgingAmountsDto
}
/** İzin: finance.ledger.read. Alacak veya borç yaşlandırması; `asOf` boşsa bugün. */
export const GetAgingReport = defineQuery<
  { readonly side: 'receivable' | 'payable'; readonly asOf?: string; readonly partnerId?: string },
  AgingReportDto
>('finance.get-aging-report.v1')
