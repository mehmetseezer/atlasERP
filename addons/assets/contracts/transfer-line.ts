/** Kıymet transferi satırı sözleşmeleri (üreten: atlas make:entity). */

export interface TransferLineDto {
  readonly id: string
  readonly sequence: number
  readonly assetId: string
  readonly note: string
}

export interface TransferLineInput {
  /** Kayıtlı satır; yeni satırda verilmez */
  readonly id?: string
  readonly assetId: string
  readonly note?: string
}
