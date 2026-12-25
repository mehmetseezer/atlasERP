/**
 * Kalite kararının stoka verdiği komutlar (Modül Kitapçığı stock ve quality, "Sözleşmeler"; ADR-0028). Komut
 * çağıranın transaction'ına katılır. Karantinadaki mal şirketin stokudur ama satışa ve üretime ayrılamaz.
 */
import { defineCommand } from '@atlas/sdk'
import type { SourceRef } from './transfer.ts'

export interface QuarantineLine {
  readonly variantId: string
  /** Stok biriminde */
  readonly qty: string
  /** Lot/seri takipli üründe hangi lotların taşınacağı; boşsa stok kendi sırasıyla seçer */
  readonly lots?: ReadonlyArray<{ readonly code: string; readonly qty: string }>
}

export interface QuarantineInput {
  /** Kararı veren belge: `{ type: 'quality.inspection', id, no }` */
  readonly source: SourceRef
  readonly warehouseId: string
  readonly date: string
  readonly lines: readonly QuarantineLine[]
}

/** İzin: stock.quarantine.post. Malı deponun ana stokundan karantinaya alır; lokasyon yoksa açılır. */
export const MoveToQuarantine = defineCommand<QuarantineInput, { readonly transferNo: string }>('stock.move-to-quarantine.v1')
/** İzin: stock.quarantine.post. Malı karantinadan ana stoka bırakır; bekleyen emirler kendiliğinden hazır olur. */
export const ReleaseFromQuarantine = defineCommand<QuarantineInput, { readonly transferNo: string }>('stock.release-from-quarantine.v1')
/** İzin: stock.quarantine.post. Karantinadaki malı hurdaya ayırır; değeri `stock.valuation-posted.v1` ile fire olur. */
export const ScrapFromQuarantine = defineCommand<QuarantineInput, { /** Hurdaya ayrılan malın stok değeri (ölçek 2) */ readonly value: string }>('stock.scrap-from-quarantine.v1')
