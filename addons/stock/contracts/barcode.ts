/** Barkod okutma: ürün (ambalaj barkodu dahil), lokasyon, lot/seri ve GS1 etiketleri. */
import { defineQuery } from '@atlas/sdk'

export type ScanResultDto =
  | {
      readonly kind: 'product'
      readonly variantId: string
      readonly variantCode: string
      readonly variantName: string
      readonly tracking: 'none' | 'lot' | 'serial'
      readonly uomCode: string
      /** Okutmanın karşılığı, stok biriminde (ambalaj barkodunda koli içi miktar) */
      readonly qty: string
      /** GS1 etiketinden ya da okutulan lot/seri numarasından */
      readonly lotCode: string | null
      readonly expiryDate: string | null
    }
  | { readonly kind: 'location'; readonly locationId: string; readonly path: string; readonly name: string; readonly warehouseId: string }

/** İzin: stock.move.read. Okutulan kodun karşılığı; tanınmazsa NotFoundError. */
export const ResolveScan = defineQuery<{ readonly code: string }, ScanResultDto>('stock.resolve-scan.v1')
