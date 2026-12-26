/** Yıl sonu kapanışı sözleşmeleri (iş kuralı 9). İzin: accounting.year.close */
import { defineCommand, defineQuery } from '@atlas/sdk'

export interface YearEndEntryDto {
  readonly step: 'cost' | 'tax' | 'result' | 'closing' | 'opening' | 'transfer'
  readonly title: string
  readonly date: string
  /** Yıl kapanmadıysa null */
  readonly entry: { readonly id: string; readonly number: string } | null
  readonly total: string
  /** Hesap başına toplanmış satırlar; fişte cari, kasa ve döviz kırılımı da vardır */
  readonly lines: ReadonlyArray<{
    readonly accountCode: string
    readonly accountName: string
    readonly debit: string
    readonly credit: string
  }>
}
export interface YearEndDto {
  readonly fiscalYearId: string
  readonly year: number
  readonly version: number
  readonly status: 'open' | 'closing' | 'closed'
  /** Kapanmış yılda oluşan, açık yılda oluşacak fişler */
  readonly entries: readonly YearEndEntryDto[]
  /** Kâr artı, zarar eksi */
  readonly profitBeforeTax: string
  /** Kapanışta ayrılacak karşılık; kapanmış yılda ayrılmış olan */
  readonly tax: string
  /** 691'in toplamı: elle ayrılmış karşılık dahil */
  readonly totalTax: string
  /** Parametrelerdeki orana göre önerilen karşılık */
  readonly suggestedTax: string
  readonly netProfit: string
  /** Kapatmayı (kapanmış yılda geri almayı) engelleyen durumlar */
  readonly problems: readonly string[]
  readonly warnings: readonly string[]
}
/** `tax` verilmezse önerilen karşılıkla önizler; kapanmış yılda yok sayılır. */
export const GetYearEnd = defineQuery<{ readonly fiscalYearId: string; readonly tax?: string }, YearEndDto>(
  'accounting.get-year-end.v1'
)
/**
 * Kapanış ve açılış fişlerini kesinleştirir, yılın bütün dönemlerini kilitler. `profitBeforeTax` önizlemede
 * görülen kârdır; bu arada defter değiştiyse kapatmaz.
 */
export const CloseFiscalYear = defineCommand<
  { readonly fiscalYearId: string; readonly version: number; readonly tax?: string; readonly profitBeforeTax?: string },
  YearEndDto
>('accounting.close-fiscal-year.v1')
/** Yıl sonu fişlerini aynı tarihli ters fişlerle kapatır, yılı ve Aralık dönemini yeniden açar. */
export const ReopenFiscalYear = defineCommand<{ readonly fiscalYearId: string; readonly reason: string }, YearEndDto>(
  'accounting.reopen-fiscal-year.v1'
)
