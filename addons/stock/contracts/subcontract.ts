/**
 * Fason üretimin stok sözleşmeleri (ADR-0020): malzemenin fasoncu lokasyonuna sevki ve geri alınması, fasoncudaki
 * miktarların okunması, hizmet siparişinin istenmesi ve fiyatının geri okunması. Tüketim ConsumeMaterials iledir.
 */
import { defineCommand, defineProviderPoint, defineQuery } from '@atlas/sdk'
import type { SourceRef } from './transfer.ts'

export interface SubcontractLine {
  readonly sourceLineId: string
  readonly variantId: string
  /** Stok biriminde */
  readonly qty: string
}
export interface ShipToSubcontractorInput {
  /** Fason operasyon: `{ type: 'manufacturing.subcontract', id, no }` */
  readonly source: SourceRef
  /** Malzemeyi rezerve etmiş belge (iş emri); gönderilen satırların rezervasyonu sevk emrine geçer */
  readonly reservedFor: SourceRef
  readonly warehouseId: string
  readonly partner: { readonly id: string; readonly code: string; readonly name: string }
  readonly date: string
  readonly lines: readonly SubcontractLine[]
}
/** İzin: stock.order.request. Fasoncu lokasyonuna sevk emri açar; malzeme emir doğrulanınca yer değiştirir, stok değeri değişmez. */
export const ShipToSubcontractor = defineCommand<ShipToSubcontractorInput, { readonly transferNo: string; readonly status: 'ready' | 'waiting' }>(
  'stock.ship-to-subcontractor.v1'
)
/** İzin: stock.production.post. Fasoncuda kalan malzemeyi depoya geri alır; hareket hemen işlenir. */
export const ReturnFromSubcontractor = defineCommand<
  { readonly source: SourceRef; readonly warehouseId: string; readonly partnerId: string; readonly date: string; readonly lines: readonly SubcontractLine[] },
  { readonly transferNo: string }
>('stock.return-from-subcontractor.v1')

export interface SubcontractMaterialDto {
  readonly sourceLineId: string
  /** Doğrulanmamış sevk emirlerinde */
  readonly shipping: string
  /** Sevk edilen eksi geri alınan; tüketim düşülmez */
  readonly delivered: string
}
/** İzin: stock.order.request. Kaynağın fasoncuya giden malzemeleri. */
export const GetSubcontractMaterials = defineQuery<{ readonly source: SourceRef }, readonly SubcontractMaterialDto[]>('stock.get-subcontract-materials.v1')

export interface RequestSubcontractServiceInput {
  readonly source: SourceRef
  readonly warehouseId: string
  readonly partnerId: string
  readonly serviceVariantId: string
  readonly qty: string
  readonly qtyReceived: string
  readonly neededBy?: string
  readonly cancelled?: boolean
}
/** İzin: stock.order.request. Fason hizmetin son durumunu `stock.subcontract-changed.v1` olarak yayımlar. */
export const RequestSubcontractService = defineCommand<RequestSubcontractServiceInput, void>('stock.request-subcontract-service.v1')

export interface SubcontractServiceInput {
  /** Siparişi sorulan fason operasyonlar */
  readonly sourceIds: readonly string[]
  /** Siparişten önceki (standart) maliyet için fiyatı sorulan hizmetler */
  readonly rates: ReadonlyArray<{ readonly partnerId: string; readonly variantId: string; readonly qty: string }>
}
export interface SubcontractServices {
  /** Birim maliyet yerel para biriminde, ölçek 4; siparişte fiyat yoksa '' */
  readonly orders: ReadonlyArray<{ readonly sourceId: string; readonly orderNo: string; readonly unitCost: string }>
  readonly rates: ReadonlyArray<{ readonly partnerId: string; readonly variantId: string; readonly unitCost: string }>
}
/** Satın almanın fason hizmet siparişleri ve fiyatları; stok yalnızca aktarır. */
export const SubcontractService = defineProviderPoint<SubcontractServiceInput, SubcontractServices>('stock.subcontract-service')
/** İzin: stock.production.post. Satın alma kurulu değilse boş döner. */
export const GetSubcontractServices = defineQuery<SubcontractServiceInput, SubcontractServices>('stock.get-subcontract-services.v1')
