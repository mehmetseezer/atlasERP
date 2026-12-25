/** Satış tahmini satırı sözleşmeleri (üreten: atlas make:entity). */

export interface ForecastLineDto {
  readonly id: string
  readonly sequence: number
  readonly period: string
  readonly qty: string
}

export interface ForecastLineInput {
  /** Kayıtlı satır; yeni satırda verilmez */
  readonly id?: string
  readonly period: string
  readonly qty: string
}
