/** Stok durumu, hareket ve maliyet sorguları (Modül Kitapçığı stock, "Sözleşmeler"). */
import { defineQuery } from '@atlas/sdk'

export interface AvailabilityDto {
  readonly variantId: string
  /** İç lokasyonlardaki miktar (karantina ve bloke dahil) */
  readonly onHand: string
  readonly reserved: string
  /** Karantina ve bloke lokasyonlardaki miktar */
  readonly blocked: string
  /** eldeki − rezerve − karantina/bloke (iş kuralı 4) */
  readonly available: string
  /** Açık mal kabul emirlerindeki ve başka depodan yola çıkmış miktar */
  readonly incoming: string
}

export interface QuantDto {
  readonly variantId: string
  readonly variantCode: string
  readonly variantName: string
  readonly warehouseId: string
  readonly locationId: string
  readonly locationPath: string
  readonly lotCode: string | null
  readonly expiryDate: string | null
  /** Malın sahibi cari; null ise şirketin malı */
  readonly ownerId: string | null
  readonly qty: string
  readonly reservedQty: string
}

export interface MoveDto {
  readonly id: string
  readonly date: string
  readonly variantId: string
  readonly variantCode: string
  readonly variantName: string
  readonly qty: string
  readonly fromLocationPath: string
  readonly toLocationPath: string
  readonly lotCode: string | null
  readonly ownerId: string | null
  readonly unitCost: string
  readonly value: string
  readonly reason: string
  readonly transferId: string | null
  readonly transferNumber: string | null
}

export interface LotDto {
  readonly id: string
  readonly code: string
  readonly isSerial: boolean
  readonly expiryDate: string | null
  readonly qty: string
}

/** İzin: stock.move.read. Yalnızca şirketin malı; carilerin emanet malı sayılmaz (ADR-0074). */
export const GetAvailability = defineQuery<
  { readonly variantId: string; readonly warehouseId?: string },
  AvailabilityDto
>('stock.get-availability.v1')
/**
 * İzin: stock.move.read. Lokasyon bazında anlık miktar (sıfır olmayanlar), carilerin malı dahil. `owner`: `own` şirketin
 * malı, `partners` carilerin malı ya da bir carinin kimliği.
 */
export const ListQuants = defineQuery<
  { readonly owner?: string; readonly variantId?: string; readonly warehouseId?: string; readonly locationId?: string },
  QuantDto[]
>('stock.list-quants.v1')
/** İzin: stock.move.read */
export const ListMoves = defineQuery<
  { readonly variantId?: string; readonly transferId?: string; readonly limit?: number },
  MoveDto[]
>('stock.list-moves.v1')
/** İzin: stock.move.read. Şirketin eldeki lot/serileri ve SKT. */
export const GetLots = defineQuery<{ readonly variantId: string; readonly warehouseId?: string }, LotDto[]>(
  'stock.get-lots.v1'
)
/** İzin: stock.valuation.read. Ortalama ya da son bilinen birim maliyet (ölçek 4). */
export const GetUnitCost = defineQuery<
  { readonly variantId: string; readonly warehouseId?: string },
  { readonly unitCost: string; readonly method: 'average' | 'fifo' }
>('stock.get-unit-cost.v1')

export interface StockProductDto {
  readonly variantId: string
  readonly code: string
  readonly name: string
  readonly uomCode: string
  readonly tracking: 'none' | 'lot' | 'serial'
}
/** İzin: stock.transfer.read. Transfer satırında seçilebilecek stoklu ürünler (kod, ad, barkodla arama). */
export const ListStockProducts = defineQuery<{ readonly search?: string }, StockProductDto[]>('stock.list-stock-products.v1')

export interface GoodsOwnerDto {
  readonly id: string
  readonly name: string
}
/**
 * İzin: stock.move.read. Malı depoda durabilecek cariler; `ids` verilirse yalnızca onların adı. Cariler modülü yoksa ya da
 * kullanıcının carileri görme izni yoksa boş döner.
 */
export const ListGoodsOwners = defineQuery<{ readonly ids?: readonly string[] }, GoodsOwnerDto[]>('stock.list-goods-owners.v1')
