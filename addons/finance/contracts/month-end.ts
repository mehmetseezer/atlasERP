/** Ay kapanışının finanstan okudukları: kesinleşmemiş belgeler, yapılmamış değerleme ve defterle karşılaştırılan bakiyeler (ADR-0082). */
import { defineQuery } from '@atlas/sdk'

export type OpenDocumentKindDto = 'invoice' | 'bill' | 'receipt' | 'payment' | 'cash_entry' | 'instrument_slip'
export interface MonthEndStatusDto {
  /** Aralıkta tarihli, kesinleşmemiş belgeler; olmayan tür listede yoktur */
  readonly open: ReadonlyArray<{ readonly kind: OpenDocumentKindDto; readonly count: number }>
  /** Aralığın son gününde değerlenmesi gereken ama değerlenmemiş döviz bakiyeleri */
  readonly revaluations: ReadonlyArray<{
    readonly currencyCode: string
    readonly gain: string
    readonly loss: string
    /** O günün kuru girilmemiş; fark hesaplanamıyor */
    readonly rateMissing: boolean
  }>
}
/** İzin: finance.report.read */
export const GetMonthEndStatus = defineQuery<{ readonly from: string; readonly to: string }, MonthEndStatusDto>('finance.get-month-end-status.v1')

export interface ControlBalanceDto {
  readonly kind: 'partner' | 'cashbox' | 'bank'
  readonly id: string
  readonly code: string
  readonly name: string
  /** TRY, borç eksi alacak; o gün yapılan değerlemenin farkı dahil */
  readonly balance: string
}
export interface ControlBalancesDto {
  readonly date: string
  readonly rows: readonly ControlBalanceDto[]
  /** Kasa ve banka bakiyelerini görme izni yoksa yalnızca cariler döner */
  readonly moneyHidden: boolean
}
/** Carilerin, kasaların ve banka hesaplarının gün sonu bakiyesi; bakiyesi sıfır olan dönmez. İzin: finance.report.read */
export const GetControlBalances = defineQuery<{ readonly date: string }, ControlBalancesDto>('finance.get-control-balances.v1')
