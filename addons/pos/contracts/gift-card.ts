/** Hediye çekleri sözleşmeleri (üreten: atlas make:entity). */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

export interface GiftCardDto {
  readonly id: string
  readonly code: string
  readonly amount: string | null
  readonly balance: string | null
  readonly issuedOn: string | null
  readonly validTo: string | null
  readonly receiptId: string
  readonly active: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface GiftCardInput {
  readonly code: string
  readonly validTo?: string
  readonly active?: boolean
}

/** İzin: pos.gift-card.read */
export const ListGiftCards = defineQuery<Record<string, never>, GiftCardDto[]>('pos.list-gift-cards.v1')
/** İzin: pos.gift-card.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageGiftCards = defineQuery<{ readonly grid: PageRequest }, PageResult<GiftCardDto>>('pos.page-gift-cards.v1')
/** İzin: pos.gift-card.read */
export const GetGiftCard = defineQuery<{ readonly id: string }, GiftCardDto>('pos.get-gift-card.v1')
/** İzin: pos.gift-card.create */
export const CreateGiftCard = defineCommand<GiftCardInput, GiftCardDto>('pos.create-gift-card.v1')
/** İzin: pos.gift-card.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateGiftCard = defineCommand<
  GiftCardInput & { readonly id: string; readonly version: number },
  GiftCardDto
>('pos.update-gift-card.v1')
/** İzin: pos.gift-card.delete */
export const DeleteGiftCard = defineCommand<{ readonly id: string }, void>('pos.delete-gift-card.v1')
