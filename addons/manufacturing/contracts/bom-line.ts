/** Ürün reçetesi satırı sözleşmeleri (üreten: atlas make:entity). */

export interface BomLineDto {
  readonly id: string
  readonly sequence: number
  readonly variantId: string
  readonly qty: string
  readonly uomCode: string
  readonly scrapPercent: string
  readonly operationNo: number | null
}

export interface BomLineInput {
  /** Kayıtlı satır; yeni satırda verilmez */
  readonly id?: string
  readonly variantId: string
  readonly qty: string
  readonly uomCode?: string
  readonly scrapPercent: string
  readonly operationNo?: number
}
