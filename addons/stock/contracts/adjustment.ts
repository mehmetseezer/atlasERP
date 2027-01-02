/**
 * Fire ve düzeltme fişi (ADR-0077): kırılan, süresi geçen, kaybolan ya da bulunan mal gerekçesiyle yazılır, onayla stoktan
 * düşer. `draft` → `submitted` (mal fişe ayrılır) → `done` (hareket ve değerleme) · `cancelled`.
 */
import { defineCommand, defineQuery } from '@atlas/sdk'

/** `found` stoka giriştir; `lost` ve `found` sayım farkı, ötekiler fire değeri üretir */
export type AdjustmentReason = 'damaged' | 'expired' | 'sample' | 'lost' | 'found'
export type AdjustmentStatus = 'draft' | 'submitted' | 'done' | 'cancelled'
export const ADJUSTMENT_REASONS: readonly AdjustmentReason[] = ['damaged', 'expired', 'sample', 'lost', 'found']

export interface AdjustmentLineDto {
  readonly id: string
  readonly sequence: number
  readonly variantId: string
  readonly variantCode: string
  readonly variantName: string
  readonly uomCode: string
  readonly locationId: string
  readonly locationPath: string
  readonly lotCode: string | null
  readonly ownerId: string | null
  readonly qty: string
  /** Onaylanınca hareketin değeri (ölçek 2) */
  readonly value: string
}
export interface AdjustmentSummaryDto {
  readonly id: string
  readonly number: string
  readonly warehouseId: string
  readonly reason: AdjustmentReason
  readonly date: string
  readonly status: AdjustmentStatus
  readonly lineCount: number
  readonly value: string
  readonly createdBy: string | null
}
export interface AdjustmentDto extends AdjustmentSummaryDto {
  readonly notes: string
  /** Onaylayan geri gönderdiyse gerekçesi */
  readonly returnNote: string
  readonly approvedBy: string | null
  readonly doneAt: string | null
  readonly version: number
  readonly lines: readonly AdjustmentLineDto[]
}
export interface AdjustmentLineInput {
  readonly variantId: string
  readonly locationId: string
  readonly lotCode?: string
  readonly ownerId?: string
  /** Stok biriminde */
  readonly qty: string
}
export interface AdjustmentInput {
  readonly warehouseId: string
  readonly reason: AdjustmentReason
  readonly date: string
  readonly notes?: string
  readonly lines: readonly AdjustmentLineInput[]
}

/** İzin: stock.adjustment.read */
export const ListAdjustments = defineQuery<{ readonly status?: AdjustmentStatus }, AdjustmentSummaryDto[]>('stock.list-adjustments.v1')
/** İzin: stock.adjustment.read */
export const GetAdjustment = defineQuery<{ readonly id: string }, AdjustmentDto>('stock.get-adjustment.v1')
/** İzin: stock.adjustment.create. Satırsız açılabilir. */
export const CreateAdjustment = defineCommand<AdjustmentInput, AdjustmentDto>('stock.create-adjustment.v1')
/** İzin: stock.adjustment.create. Yalnızca taslak; depo ve sebep değişmez. */
export const UpdateAdjustment = defineCommand<Pick<AdjustmentInput, 'date' | 'notes' | 'lines'> & { readonly id: string; readonly version: number }, AdjustmentDto>(
  'stock.update-adjustment.v1'
)
/** İzin: stock.adjustment.create. Mal fişe ayrılır; başka emre ayrılmışsa o emir yeniden mal arar. */
export const SubmitAdjustment = defineCommand<{ readonly id: string }, AdjustmentDto>('stock.submit-adjustment.v1')
/** İzin: stock.adjustment.approve. Onaya gönderilmiş fişi gerekçesiyle açana geri verir. */
export const ReturnAdjustment = defineCommand<{ readonly id: string; readonly note: string }, AdjustmentDto>('stock.return-adjustment.v1')
/** İzin: stock.adjustment.approve. Ayardaki tutarı aşan fişi açan kişi onaylayamaz. */
export const ApproveAdjustment = defineCommand<{ readonly id: string }, AdjustmentDto>('stock.approve-adjustment.v1')
/** İzin: stock.adjustment.create */
export const CancelAdjustment = defineCommand<{ readonly id: string }, AdjustmentDto>('stock.cancel-adjustment.v1')
