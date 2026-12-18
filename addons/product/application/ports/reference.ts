/** base vergileri, para birimleri ve kullanıcılar. Uygulaması infrastructure/adapters/base-references.ts içindedir. */
export interface TaxRef {
  readonly id: string
  readonly name: string
  readonly type: string
  readonly scope: 'sale' | 'purchase' | 'both'
  readonly rate: { readonly numerator: number; readonly denominator: number }
  readonly rateText: string
  readonly isActive: boolean
}

export interface References {
  taxes(): Promise<TaxRef[]>
  /** Belge tarihinde geçerli oran sürümleri (oran geçmişi zinciri çözülür). */
  resolveTaxes(taxIds: readonly string[], date: string, direction: 'sale' | 'purchase'): Promise<TaxRef[]>
  currencies(): Promise<string[]>
  users(): Promise<Array<{ id: string; name: string }>>
}
