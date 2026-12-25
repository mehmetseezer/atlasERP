/** AQL tablosu satırı sözleşmeleri (üreten: atlas make:entity). */

export interface AqlTableLineDto {
  readonly id: string
  readonly sequence: number
  readonly lotFrom: number
  readonly lotTo: number | null
  readonly sampleSize: number
  readonly acceptNumber: number
}

export interface AqlTableLineInput {
  /** Kayıtlı satır; yeni satırda verilmez */
  readonly id?: string
  readonly lotFrom: number
  readonly lotTo?: number
  readonly sampleSize: number
  readonly acceptNumber: number
}
