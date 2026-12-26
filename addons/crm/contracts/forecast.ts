/** Aylık satış tahmini (Modül Kitapçığı crm, "Raporlar"). Tutarlar şirket para birimindedir. */
import { defineQuery } from '@atlas/sdk'

export type ForecastGroup = 'total' | 'team' | 'owner'

export interface ForecastCellDto {
  /** Açık fırsat sayısı */
  readonly count: number
  /** Açık fırsatların beklenen gelirinin tamamı (en iyi durum) */
  readonly pipeline: string
  /** Beklenen gelir × olasılık */
  readonly weighted: string
  /** O ay kazanılan fırsatların beklenen geliri */
  readonly won: string
  /** Kazanılan + ağırlıklı */
  readonly forecast: string
  /** Satış hedefi; hedef yoksa ya da görme izni yoksa null */
  readonly target: string | null
}
export interface ForecastDto {
  /** YYYY-MM, sırayla */
  readonly months: readonly string[]
  readonly rows: ReadonlyArray<{
    /** Ekip ya da kullanıcı kimliği; toplamda ve sahipsizde boş */
    readonly key: string
    readonly label: string | null
    readonly months: readonly ForecastCellDto[]
    readonly total: ForecastCellDto
  }>
  readonly total: { readonly months: readonly ForecastCellDto[]; readonly total: ForecastCellDto }
  /** Tahmine girmeyen açık fırsatlar */
  readonly left: {
    /** Beklenen kapanışı dönemden önce kalmış */
    readonly overdue: number
    /** Beklenen kapanışı boş */
    readonly undated: number
    /** Dönemde olup geliri ya da olasılığı boş: ağırlıklı tutara giremez */
    readonly incomplete: number
  }
}
/** İzin: crm.opportunity.report. Kullanıcının görebildiği fırsatlar, beklenen kapanış ayına göre. */
export const GetSalesForecast = defineQuery<{ readonly from: string; readonly months: number; readonly group: ForecastGroup }, ForecastDto>(
  'crm.report-sales-forecast.v1'
)
