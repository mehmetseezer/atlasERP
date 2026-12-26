/** Muhasebenin stok değerleme olayından okuduğu alanlar; biçim stock sözleşmesinin alt kümesidir. */
import type { StockSource } from '../../domain/posting.ts'

export interface StockValuationDocument extends StockSource {
  readonly transferId: string | null
  readonly countId?: string
  readonly documentNo?: string
  readonly date: string
}
