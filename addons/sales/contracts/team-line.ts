/** Satış ekibi satırı sözleşmeleri (üreten: atlas make:entity). */

export interface TeamLineDto {
  readonly id: string
  readonly sequence: number
  readonly userId: string
}

export interface TeamLineInput {
  /** Kayıtlı satır; yeni satırda verilmez */
  readonly id?: string
  readonly userId: string
}
