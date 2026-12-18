/** base birimlerine bağlantı (UN/ECE kodları). Uygulaması infrastructure/adapters/base-units.ts içindedir. */
export interface UnitRef {
  readonly code: string
  readonly name: string
  readonly symbol: string
  readonly categoryCode: string
  readonly categoryName: string
  readonly convertible: boolean
  readonly factor: { readonly numerator: number; readonly denominator: number }
  readonly rounding: number
}

export interface Units {
  /** Etkin birimler. */
  list(): Promise<UnitRef[]>
}
