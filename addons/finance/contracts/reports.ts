/** Finans raporları (Modül Kitapçığı finance, iş kuralı 4, 13 ve "Raporlar"). Tutarlar ondalık metindir. */
import { defineCommand, defineQuery } from '@atlas/sdk'
import type { InvoiceTypeDto } from './invoices.ts'

type Period = { readonly from?: string; readonly to?: string }

export interface UninvoicedDispatchRowDto {
  readonly dispatchNo: string
  readonly date: string
  readonly partnerId: string
  readonly partnerName: string
  readonly sourceNo: string
  readonly href: string
  /** Sevkten bu yana geçen gün */
  readonly days: number
  readonly overdue: boolean
}
export interface UninvoicedDispatchesDto {
  /** Sevk bilgisi veren modül (sales) kurulu mu */
  readonly available: boolean
  /** Fatura düzenleme süresi; 0 ise uyarı kapalıdır */
  readonly dueDays: number
  readonly overdueCount: number
  readonly rows: readonly UninvoicedDispatchRowDto[]
}

export interface VatRowDto {
  readonly type: InvoiceTypeDto
  /** "1/5" */
  readonly rate: string
  readonly exemptionCode: string
  readonly count: number
  readonly base: string
  readonly vat: string
  readonly withheld: string
  /** Beyana giren KDV: alışta tamamı, diğerlerinde tevkif edilmeyen kısım */
  readonly declared: string
}
export interface VatWithholdingRowDto {
  readonly type: InvoiceTypeDto
  readonly code: string
  readonly count: number
  readonly base: string
  readonly vat: string
  readonly withheld: string
}
export interface VatDocumentDto {
  readonly invoiceId: string
  readonly number: string
  readonly date: string
  readonly type: InvoiceTypeDto
  readonly partnerName: string
  readonly rate: string
  readonly base: string
  readonly vat: string
  readonly withholdingCode: string
  readonly withheld: string
  readonly exemptionCode: string
}
export interface VatReportDto {
  readonly from: string
  readonly to: string
  /** Hesaplanan KDV: satış ve alış iadesi */
  readonly output: readonly VatRowDto[]
  /** İndirilecek KDV: alış ve satış iadesi */
  readonly input: readonly VatRowDto[]
  readonly withholding: readonly VatWithholdingRowDto[]
  readonly totals: {
    readonly output: string
    readonly input: string
    /** Hesaplanan − indirilecek; eksi ise devreden yönündedir */
    readonly difference: string
    /** Alışta tevkif edilen, sorumlu sıfatıyla beyan edilecek KDV (2 No.lu) */
    readonly reverseCharge: string
  }
  readonly documents: readonly VatDocumentDto[]
}

export interface PartnerTurnoverRowDto {
  readonly partnerId: string
  readonly partnerCode: string
  readonly partnerName: string
  readonly taxNumber: string
  readonly count: number
  /** KDV hariç, TRY */
  readonly total: string
}
export interface PartnerTurnoverDto {
  readonly side: 'ba' | 'bs'
  readonly from: string
  readonly to: string
  readonly threshold: string
  readonly rows: readonly PartnerTurnoverRowDto[]
  readonly total: string
}

export interface CashClosingDto {
  readonly expected: string
  readonly counted: string
  readonly difference: string
  readonly note: string
  readonly closedAt: string
  /** Sayımdan sonra güne hareket eklendi ya da iptal edildi */
  readonly stale: boolean
}
export interface CashDayDto {
  readonly date: string
  readonly opening: string
  readonly totalIn: string
  readonly totalOut: string
  readonly closing: string
  readonly count: CashClosingDto | null
}
export interface CashReportBoxDto {
  readonly cashboxId: string
  readonly code: string
  readonly name: string
  readonly currencyCode: string
  readonly isActive: boolean
  readonly opening: string
  readonly totalIn: string
  readonly totalOut: string
  readonly closing: string
  readonly days: readonly CashDayDto[]
}
export interface CashReportDto {
  readonly from: string
  readonly to: string
  readonly cashboxes: readonly CashReportBoxDto[]
}

/** Faturalanmamış sevkler (iş kuralı 4). İzin: finance.invoice.read */
export const ListUninvoicedDispatches = defineQuery<Record<string, never>, UninvoicedDispatchesDto>(
  'finance.list-uninvoiced-dispatches.v1'
)
/** KDV dökümü; dönem boşsa içinde bulunulan ay. İzin: finance.report.read */
export const GetVatReport = defineQuery<Period, VatReportDto>('finance.get-vat-report.v1')
/** Cari bazında fatura toplamları (Ba/Bs mutabakatı); eşik boşsa 5.000 TL. İzin: finance.report.read */
export const GetPartnerTurnover = defineQuery<
  Period & { readonly side: 'ba' | 'bs'; readonly threshold?: string },
  PartnerTurnoverDto
>('finance.get-partner-turnover.v1')
/** Kasa raporu; kullanıcının görebildiği kasalar. İzin: finance.cash.read */
export const GetCashReport = defineQuery<Period & { readonly cashboxId?: string }, CashReportDto>(
  'finance.get-cash-report.v1'
)
/** Gün sonu sayımı; aynı gün yeniden sayılabilir. İzin: finance.cash.manage */
export const CloseCashDay = defineCommand<
  { readonly cashboxId: string; readonly date: string; readonly counted: string; readonly note?: string },
  CashClosingDto
>('finance.close-cash-day.v1')

export type CashFlowKindDto = 'receivables' | 'instruments_in' | 'payables' | 'instruments_out' | 'requests' | 'planned'
export type CashFlowAmountsDto = Readonly<Record<CashFlowKindDto, string>>
export interface CashFlowDto {
  readonly unit: 'week' | 'month'
  readonly withOverdue: boolean
  /** TL; bütün kasa ve banka bakiyelerini görme izni yoksa null, dönemlerin `closing` alanı da null olur */
  readonly opening: string | null
  readonly periods: ReadonlyArray<{
    readonly from: string
    readonly to: string
    readonly amounts: CashFlowAmountsDto
    readonly net: string
    readonly closing: string | null
  }>
  readonly overdue: CashFlowAmountsDto
  /** Son dönemden sonra vadesi gelenler */
  readonly later: CashFlowAmountsDto
  /** Bugünün kuru bulunamadığı için belge kuruyla çevrilen para birimleri */
  readonly oldRates: readonly string[]
}
/** Nakit akış: açık faturalar, çek ve senetler, ödeme talepleri ve düzenli ödemeler vadesine göre; gecikmiş alacak, müşteri söz verdiyse o güne yazılır. İzin: finance.report.read */
export const GetCashFlow = defineQuery<{ readonly unit?: 'week' | 'month'; readonly withOverdue?: boolean }, CashFlowDto>('finance.get-cash-flow.v1')
