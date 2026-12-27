/** Kıymet transferleri sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type StateTone, type PageRequest, type PageResult } from '@atlas/sdk'
import type { TransferLineDto, TransferLineInput } from './transfer-line.ts'

export interface TransferDto {
  readonly id: string
  readonly number: string
  readonly happenedOn: string
  readonly locationId: string | null
  readonly custodianUserId: string | null
  readonly costCenter: string
  readonly notes: string
  readonly status: TransferStatus
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface TransferInput {
  readonly happenedOn: string
  readonly locationId?: string
  readonly custodianUserId?: string
  readonly costCenter?: string
  readonly notes?: string
}

/** Satırlarıyla birlikte kayıt */
export interface TransferDetailDto extends TransferDto {
  readonly lines: readonly TransferLineDto[]
}

/** Belge bütün satırlarıyla kaydedilir: listede olmayan satır silinir. */
export interface TransferDocumentInput extends TransferInput {
  readonly lines: readonly TransferLineInput[]
}

/** İzin: assets.transfer.read */
export const ListTransfers = defineQuery<Record<string, never>, TransferDto[]>('assets.list-transfers.v1')
/** İzin: assets.transfer.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageTransfers = defineQuery<{ readonly grid: PageRequest }, PageResult<TransferDto>>('assets.page-transfers.v1')
/** İzin: assets.transfer.read */
export const GetTransfer = defineQuery<{ readonly id: string }, TransferDetailDto>('assets.get-transfer.v1')
/** İzin: assets.transfer.create */
export const CreateTransfer = defineCommand<TransferDocumentInput, TransferDetailDto>('assets.create-transfer.v1')
/** İzin: assets.transfer.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateTransfer = defineCommand<
  TransferDocumentInput & { readonly id: string; readonly version: number },
  TransferDetailDto
>('assets.update-transfer.v1')
/** İzin: assets.transfer.delete */
export const DeleteTransfer = defineCommand<{ readonly id: string }, void>('assets.delete-transfer.v1')

export type TransferStatus = 'draft' | 'done'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const TransferMachine = translated({
  initial: 'draft',
  states: [
    { id: 'draft', label: 'Taslak' },
    { id: 'done', label: 'Tamamlandı', tone: 'success' },
  ],
  transitions: [
    { id: 'complete', label: 'Transfer et', from: ['draft'], to: 'done', group: 'Süreç', requireLines: true },
  ],
} as const satisfies {
  initial: TransferStatus
  states: ReadonlyArray<{ id: TransferStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly TransferStatus[]; to: TransferStatus; group: string; requireLines: boolean }>
})

/** İzin: assets.transfer.complete. Transfer et: draft → done */
export const CompleteTransfer = defineCommand<{ readonly id: string; readonly version: number }, TransferDetailDto>(
  'assets.complete-transfer.v1'
)
/** İzin: assets.transfer.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListTransferLinkChoices = defineQuery<
  { readonly source: 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('assets.list-transfer-link-choices.v1')
export interface TransferTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: assets.transfer.read. Kaydın geçmişi, en yeni önce. */
export const GetTransferTimeline = defineQuery<{ readonly id: string }, TransferTimelineItem[]>('assets.get-transfer-timeline.v1')
