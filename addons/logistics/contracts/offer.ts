/** Nakliyeci teklifleri sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type StateTone, type PageRequest, type PageResult } from '@atlas/sdk'

export interface OfferDto {
  readonly id: string
  readonly number: string
  readonly orderId: string
  readonly carrierId: string
  readonly amount: string
  readonly plate: string
  readonly availableOn: string | null
  readonly notes: string
  readonly status: OfferStatus
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface OfferInput {
  readonly orderId: string
  readonly carrierId: string
  readonly amount: string
  readonly plate?: string
  readonly availableOn?: string
  readonly notes?: string
}

/** İzin: logistics.offer.read */
export const ListOffers = defineQuery<Record<string, never>, OfferDto[]>('logistics.list-offers.v1')
/** İzin: logistics.offer.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageOffers = defineQuery<{ readonly grid: PageRequest }, PageResult<OfferDto>>('logistics.page-offers.v1')
/** İzin: logistics.offer.read */
export const GetOffer = defineQuery<{ readonly id: string }, OfferDto>('logistics.get-offer.v1')
/** İzin: logistics.offer.create */
export const CreateOffer = defineCommand<OfferInput, OfferDto>('logistics.create-offer.v1')
/** İzin: logistics.offer.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateOffer = defineCommand<
  OfferInput & { readonly id: string; readonly version: number },
  OfferDto
>('logistics.update-offer.v1')
/** İzin: logistics.offer.delete */
export const DeleteOffer = defineCommand<{ readonly id: string }, void>('logistics.delete-offer.v1')

export type OfferStatus = 'open' | 'accepted' | 'rejected'

/**
 * Durum makinesi (üreten: atlas make:entity --states/--transitions). Kimlik bandındaki süreç adımları
 * ve işlem bölmesindeki "Süreç" düğmeleri buradan üretilir; elle yazılmaz (Modül Kitapçığı 02, kural 6).
 */
export const OfferMachine = translated({
  initial: 'open',
  states: [
    { id: 'open', label: 'Bekliyor', tone: 'info' },
    { id: 'accepted', label: 'Kabul edildi', tone: 'success' },
    { id: 'rejected', label: 'Uygun değil', aside: true },
  ],
  transitions: [
    { id: 'accept', label: 'Kabul et ve araç ata', from: ['open'], to: 'accepted', group: 'Süreç' },
    { id: 'reject', label: 'Uygun değil', from: ['open'], to: 'rejected', group: 'Süreç' },
  ],
} as const satisfies {
  initial: OfferStatus
  states: ReadonlyArray<{ id: OfferStatus; label: string; tone?: StateTone; aside?: boolean }>
  transitions: ReadonlyArray<{ id: string; label: string; from: readonly OfferStatus[]; to: OfferStatus; group: string }>
})

/** İzin: logistics.offer.accept. Kabul et ve araç ata: open → accepted */
export const AcceptOffer = defineCommand<{ readonly id: string; readonly version: number }, OfferDto>(
  'logistics.accept-offer.v1'
)

/** İzin: logistics.offer.reject. Uygun değil: open → rejected */
export const RejectOffer = defineCommand<{ readonly id: string; readonly version: number }, OfferDto>(
  'logistics.reject-offer.v1'
)
