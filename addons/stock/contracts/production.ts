/**
 * Üretimin stoka verdiği komutlar (Modül Kitapçığı stock ve manufacturing, "Sözleşmeler"). Komut çağıranın
 * transaction'ına katılır; hareketler "Üretim hareketleri" listesinde iş emrinin numarasıyla görünür.
 */
import { defineCommand, defineQuery } from '@atlas/sdk'
import type { SourceRef } from './transfer.ts'

export interface ProductionLot {
  readonly code: string
  readonly qty: string
  readonly expiryDate?: string
}

export interface ConsumeMaterialsInput {
  /** İş emri: `{ type: 'manufacturing.work-order', id, no }` */
  readonly source: SourceRef
  readonly warehouseId: string
  readonly date: string
  /** Fasoncudaki malzeme tüketilir (ADR-0019); boşsa depodan */
  readonly subcontractorId?: string
  readonly lines: ReadonlyArray<{
    readonly sourceLineId: string
    readonly variantId: string
    /** Stok biriminde */
    readonly qty: string
    /** Takipli üründe boşsa lotlar FEFO sırasıyla seçilir */
    readonly lots?: readonly ProductionLot[]
  }>
}

export interface ConsumeMaterialsResult {
  readonly transferNo: string | null
  /** Çıkan malın stok maliyeti (ölçek 2); stoklu olmayan satırda sıfır */
  readonly lines: ReadonlyArray<{ readonly sourceLineId: string; readonly value: string }>
}

export interface ReceiveProductionInput {
  readonly source: SourceRef
  readonly warehouseId: string
  readonly date: string
  readonly sourceLineId: string
  readonly variantId: string
  /** Stok biriminde */
  readonly qty: string
  /** Mamulün birim maliyeti (ölçek 4); iş emri kapanınca AdjustReceiptCost ile gerçekleşene çekilir */
  readonly unitCost: string
  readonly lots?: readonly ProductionLot[]
  /** Siparişe üretim: giren mal önce bu belgenin bekleyen sevkine rezerve edilir */
  readonly reserveFor?: SourceRef
}

/** İzin: stock.production.post. Malzemeyi üretime çıkarır; önce iş emrinin rezervasyonu kullanılır. Stok yetmezse hata verir. */
export const ConsumeMaterials = defineCommand<ConsumeMaterialsInput, ConsumeMaterialsResult>('stock.consume-materials.v1')
/** İzin: stock.production.post. Mamulü üretimden stoka alır. */
export const ReceiveProduction = defineCommand<ReceiveProductionInput, { readonly transferNo: string }>('stock.receive-production.v1')
/**
 * İzin: stock.order.request. Eksik malzemeyi ikmal önerisi olarak yayımlar (`stock.reorder-suggested.v1`).
 * Miktar deponun toplam eksiğidir; açık mal kabuller ve satın almanın beklenen girişleri düşülür.
 */
export const ReportShortage = defineCommand<
  { readonly source: SourceRef; readonly warehouseId: string; readonly lines: ReadonlyArray<{ readonly variantId: string; readonly qty: string }> },
  { readonly suggested: number }
>('stock.report-shortage.v1')
/** İzin: stock.production.post. İş emrinin standart maliyeti için güncel birim maliyetler (ölçek 4); hareketi olmayan üründe sıfır. */
export const GetMaterialCosts = defineQuery<
  { readonly warehouseId: string; readonly variantIds: readonly string[] },
  ReadonlyArray<{ readonly variantId: string; readonly unitCost: string }>
>('stock.get-material-costs.v1')
