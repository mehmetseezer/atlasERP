/** Satış hedefi satırı sözleşmeleri (üreten: atlas make:entity). */

export interface TargetLineDto {
  readonly id: string
  readonly sequence: number
  readonly month: number
  readonly revenue: string
}

export interface TargetLineInput {
  /** Kayıtlı satır; yeni satırda verilmez */
  readonly id?: string
  readonly month: number
  readonly revenue: string
}
