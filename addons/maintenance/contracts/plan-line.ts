/** Bakım planı satırı sözleşmeleri (üreten: atlas make:entity). */

export interface PlanLineDto {
  readonly id: string
  readonly sequence: number
  readonly variantId: string
  readonly partName: string
  readonly qty: string
}

export interface PlanLineInput {
  /** Kayıtlı satır; yeni satırda verilmez */
  readonly id?: string
  readonly variantId?: string
  readonly partName?: string
  readonly qty: string
}
