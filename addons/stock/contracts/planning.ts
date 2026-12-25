/**
 * İhtiyaç planlamasının (MRP) stoktan okuduğu ve stoka verdiği bilgiler: eldeki kullanılabilir miktar, tarihli talep ve
 * arz, ikmal isteği (Modül Kitapçığı manufacturing iş kuralı 8 ve Bölüm 20).
 */
import { defineCommand, defineProviderPoint, defineQuery } from '@atlas/sdk'
import type { SourceRef } from './transfer.ts'

export interface PlanningFlowDto {
  readonly variantId: string
  readonly warehouseId: string
  readonly direction: 'in' | 'out'
  /** Stok biriminde kalan miktar */
  readonly qty: string
  /** Planlanan tarih; belli değilse '' */
  readonly date: string
  /** `expected` henüz mal kabul emri açılmamış satın alma belgesi, `reservation` emre bağlanmamış rezervasyondur */
  readonly kind: 'transfer' | 'expected' | 'reservation'
  /** Talebi ya da arzı doğuran belge (ör. satış siparişi); yoksa stok emrinin kendisi */
  readonly source: Required<SourceRef>
}

export interface PlanningDataDto {
  /** Karantina ve bloke hariç eldeki miktar; rezervasyon düşülmez, karşılığı olan talepler `flows` içindedir */
  readonly onHand: ReadonlyArray<{ readonly variantId: string; readonly warehouseId: string; readonly qty: string }>
  readonly flows: readonly PlanningFlowDto[]
  /** Bu ay sevk edilen miktar: satış tahmininden düşülür */
  readonly shippedThisMonth: ReadonlyArray<{ readonly variantId: string; readonly warehouseId: string; readonly qty: string }>
  /** Tedarikçi fiyatındaki teslim süresi (gün) */
  readonly leadDays: ReadonlyArray<{ readonly variantId: string; readonly days: number }>
}

/** İzin: stock.move.read */
export const GetPlanningData = defineQuery<{ readonly warehouseId?: string }, PlanningDataDto>('stock.get-planning-data.v1')

/** Satın alma belgesinin mal kabul emri açılmamış satırı */
export interface ExpectedSupplyDto {
  readonly variantId: string
  /** Boşsa varsayılan depo */
  readonly warehouseId: string
  readonly qty: string
  /** Boşsa stok birimi */
  readonly uomCode: string
  readonly date: string
  readonly source: Required<SourceRef>
  /** İkmal önerisinden açılmış ve hâlâ taslak: yeni öneri bu belgeyi günceller */
  readonly fromSuggestion: boolean
}
export interface ExpectedSupplies {
  readonly supplies: readonly ExpectedSupplyDto[]
  readonly leadDays: ReadonlyArray<{ readonly variantId: string; readonly days: number }>
}
/** Satın almanın beklenen girişleri ve tedarikçi teslim süreleri; stok bunları mal kabul emirleriyle birleştirir. */
export const ExpectedSupply = defineProviderPoint<Record<string, never>, ExpectedSupplies>('stock.expected-supply')

export interface RequestReplenishmentInput {
  /** İsteyen planlama: `{ type: 'manufacturing.mrp-run', id, no }` */
  readonly source: SourceRef
  readonly warehouseId: string
  readonly lines: ReadonlyArray<{ readonly variantId: string; readonly qty: string; readonly neededBy?: string }>
}
/**
 * İzin: stock.order.request. Planlamanın kabul edilen satın alma ihtiyacını `stock.reorder-suggested.v1` olarak yayımlar.
 * ReportShortage toplam eksiği bildirir; buradaki miktar var olan taslağa eklenir.
 */
export const RequestReplenishment = defineCommand<RequestReplenishmentInput, { readonly requested: number }>('stock.request-replenishment.v1')
