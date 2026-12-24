/** Fırsat satırı sözleşmeleri (üreten: atlas make:entity). */

export interface OpportunityLineDto {
  readonly id: string
  readonly sequence: number
  readonly variantId: string
  readonly qty: string
  readonly unitPrice: string
  /** Tutar */
  readonly amount: string
}

export interface OpportunityLineInput {
  /** Kayıtlı satır; yeni satırda verilmez */
  readonly id?: string
  readonly variantId: string
  readonly qty: string
  readonly unitPrice: string
}
