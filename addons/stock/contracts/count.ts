/**
 * Stok sayımı (Modül Kitapçığı stock, "Durum makinesi" ve iş kuralı 11):
 * `draft` → `in_progress` (sayım listesi oluşur; freeze ise ilgili lokasyonlarda hareket durur)
 * → `review` (fark listesi) → `done` (fark hareketleri ve değerleme kaydı) · `cancelled`.
 */
import { defineCommand, defineQuery } from '@atlas/sdk'

export type CountType = 'full' | 'cycle' | 'product'
export type CountStatus = 'draft' | 'in_progress' | 'review' | 'done' | 'cancelled'

export interface CountLineDto {
  readonly id: string
  readonly variantId: string
  readonly variantCode: string
  readonly variantName: string
  readonly tracking: 'none' | 'lot' | 'serial'
  readonly locationId: string
  readonly locationPath: string
  readonly lotCode: string | null
  /** Malın sahibi cari; null ise şirketin malı */
  readonly ownerId: string | null
  /** Sayım başladığındaki miktar (ölçek 3) */
  readonly qtyExpected: string
  /** Sayılmadıysa null: fark hesabına girmez */
  readonly qtyCounted: string | null
  /** sayılan − beklenen; sayılmadıysa null */
  readonly difference: string | null
  readonly countedBy: string | null
  /** İncelemede yeniden saydırıldı */
  readonly recount: boolean
}

export interface CountSummaryDto {
  readonly id: string
  readonly number: string
  readonly warehouseId: string
  readonly locationId: string
  readonly locationPath: string
  readonly type: CountType
  readonly countDate: string
  readonly freeze: boolean
  readonly status: CountStatus
  readonly lineCount: number
  readonly countedCount: number
  readonly differenceCount: number
}

export interface CountDto extends CountSummaryDto {
  readonly variantIds: readonly string[]
  readonly notes: string
  readonly startedAt: string | null
  readonly doneAt: string | null
  readonly version: number
  readonly lines: readonly CountLineDto[]
}

export interface CountInput {
  readonly warehouseId: string
  /** Sayılacak alt ağacın kökü; boşsa deponun ana lokasyonu */
  readonly locationId?: string
  readonly type: CountType
  /** `product` türünde zorunlu */
  readonly variantIds?: readonly string[]
  readonly countDate: string
  /** Boşsa ayardaki varsayılan */
  readonly freeze?: boolean
  readonly notes?: string
}

export interface CountEntryInput {
  /** Var olan satır; boşsa (listede olmayan ürün bulundu) yeni satır açılır */
  readonly lineId?: string
  readonly variantId?: string
  readonly locationId?: string
  readonly lotCode?: string
  readonly qtyCounted: string
}

/** İzin: stock.count.read */
export const ListCounts = defineQuery<{ readonly status?: CountStatus }, CountSummaryDto[]>('stock.list-counts.v1')
/** İzin: stock.count.read */
export const GetCount = defineQuery<{ readonly id: string }, CountDto>('stock.get-count.v1')
/** İzin: stock.count.create */
export const CreateCount = defineCommand<CountInput, CountDto>('stock.create-count.v1')
/** İzin: stock.count.create. Sayım listesi o anki quants'tan oluşur. */
export const StartCount = defineCommand<{ readonly id: string }, CountDto>('stock.start-count.v1')
/** İzin: stock.count.create. Sayım girişi (yalnızca `in_progress`). */
export const SaveCountEntries = defineCommand<
  { readonly id: string; readonly entries: readonly CountEntryInput[] },
  CountDto
>('stock.save-count-entries.v1')
/** İzin: stock.count.create */
export const ReviewCount = defineCommand<{ readonly id: string }, CountDto>('stock.review-count.v1')
/** İzin: stock.count.create. İncelemedeki satırların sayımını siler ve sayımı yeniden girişe açar. */
export const RecountLines = defineCommand<{ readonly id: string; readonly lineIds: readonly string[] }, CountDto>('stock.recount-lines.v1')
/** İzin: stock.count.create. Sayılmamış satırlara sıfır yazar: rafta bulunamayan mal eksik çıkar. */
export const ZeroUncounted = defineCommand<{ readonly id: string }, CountDto>('stock.zero-uncounted.v1')
/** İzin: stock.count.validate. Farklar sayım farkı lokasyonuna hareketle kapatılır. */
export const ValidateCount = defineCommand<{ readonly id: string }, CountDto>('stock.validate-count.v1')
/** İzin: stock.count.create */
export const CancelCount = defineCommand<{ readonly id: string }, CountDto>('stock.cancel-count.v1')
