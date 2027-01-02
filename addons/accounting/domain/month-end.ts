/** Finansın ay sonu bilgisi; biçimi finans sözleşmesiyle aynıdır (finance `month-end.ts`). */
export interface MonthEndStatus {
  readonly open: ReadonlyArray<{ readonly kind: string; readonly count: number }>
  readonly revaluations: ReadonlyArray<{ readonly currencyCode: string; readonly gain: string; readonly loss: string; readonly rateMissing: boolean }>
}
export interface ControlBalances {
  readonly rows: ReadonlyArray<{ readonly kind: 'partner' | 'cashbox' | 'bank'; readonly id: string; readonly code: string; readonly name: string; readonly balance: string }>
  readonly moneyHidden: boolean
}
