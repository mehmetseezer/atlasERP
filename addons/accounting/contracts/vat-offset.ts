/** KDV mahsubu sözleşmeleri (iş kuralı 8). İzin: accounting.vat.manage */
import { defineCommand, defineQuery } from '@atlas/sdk'

export interface VatOffsetPeriodDto {
  readonly periodId: string
  /** "Mart 2026" */
  readonly periodName: string
  readonly endDate: string
  /** `done`: mahsup fişi var; `empty`: mahsup edilecek KDV yok; `pending`: 191 ya da 391 bakiyesi var */
  readonly status: 'done' | 'empty' | 'pending'
  /** Mahsuptan sonra bu döneme KDV kaydı girilmiş; iptal edilip yeniden oluşturulmalıdır */
  readonly isStale: boolean
  readonly entry: { readonly id: string; readonly number: string } | null
}
export interface VatOffsetDto extends VatOffsetPeriodDto {
  /** Fişin satırları; fiş yoksa oluşacak satırlar */
  readonly lines: ReadonlyArray<{
    readonly accountCode: string
    readonly accountName: string
    readonly debit: string
    readonly credit: string
  }>
  readonly outputVat: string
  readonly inputVat: string
  /** Önceki dönemden devreden KDV'den düşülen */
  readonly carriedUsed: string
  readonly payable: string
  /** Sonraki döneme devreden */
  readonly carriedForward: string
  /** Oluşturmayı ya da iptali engelleyen durum; yoksa boş */
  readonly problem: string
  /** Mahsup edilmemiş önceki dönemler; KDV'leri bu mahsuba girer */
  readonly earlierPending: readonly string[]
  readonly draftCount: number
  /** Bu döneme kadarki eşlenemeyen olaylar; KDV'leri defterde yoktur */
  readonly failedEventCount: number
}

export const ListVatOffsets = defineQuery<{ readonly year?: number }, VatOffsetPeriodDto[]>(
  'accounting.list-vat-offsets.v1'
)
export const GetVatOffset = defineQuery<{ readonly periodId: string }, VatOffsetDto>('accounting.get-vat-offset.v1')
/** Dönem sonu tarihli kesinleşmiş mahsup fişini oluşturur. */
export const CreateVatOffset = defineCommand<{ readonly periodId: string }, VatOffsetDto>(
  'accounting.create-vat-offset.v1'
)
/** Mahsup fişini aynı tarihli ters fişle kapatır. */
export const CancelVatOffset = defineCommand<{ readonly periodId: string; readonly reason: string }, VatOffsetDto>(
  'accounting.cancel-vat-offset.v1'
)
