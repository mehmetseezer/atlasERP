/** Finansın kesinleşmiş belgelerinin KDV satırları, TL (uygulaması infrastructure/adapters/finance.ts). */
import type { VatDocument } from '../../domain/vat-return.ts'

export interface VatDocuments {
  list(from: string, to: string): Promise<readonly VatDocument[]>
}
