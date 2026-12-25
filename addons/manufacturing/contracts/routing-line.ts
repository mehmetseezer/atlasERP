/** Rota satırı sözleşmeleri (üreten: atlas make:entity). */

export interface RoutingLineDto {
  readonly id: string
  readonly sequence: number
  readonly name: string
  readonly workcenterId: string
  readonly setupMinutes: string
  readonly runMinutes: string
  readonly qualityCheck: boolean
  readonly serviceVariantId: string | null
}

export interface RoutingLineInput {
  /** Kayıtlı satır; yeni satırda verilmez */
  readonly id?: string
  readonly name: string
  readonly workcenterId: string
  readonly setupMinutes: string
  readonly runMinutes: string
  readonly qualityCheck?: boolean
  readonly serviceVariantId?: string
}
