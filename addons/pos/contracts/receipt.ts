/** Fişler sözleşmeleri (üreten: atlas make:entity). */
import { defineCommand, defineQuery, type CustomFieldDefinition, type CustomFieldValues, type PageRequest, type PageResult } from '@atlas/sdk'

/** Tür seçenekleri */
export const ReceiptKindOptions = [
  { value: 'sale', label: 'Satış' },
  { value: 'return', label: 'İade' },
  { value: 'gift_card', label: 'Hediye çeki satışı' },
] as const
export type ReceiptKind = (typeof ReceiptKindOptions)[number]['value']

/** Durum seçenekleri */
export const ReceiptStatusOptions = [
  { value: 'draft', label: 'Askıda' },
  { value: 'paid', label: 'Ödendi' },
  { value: 'returned', label: 'İade edildi' },
  { value: 'voided', label: 'İptal' },
] as const
export type ReceiptStatus = (typeof ReceiptStatusOptions)[number]['value']

export interface ReceiptDto {
  readonly id: string
  readonly number: string
  readonly kind: ReceiptKind | null
  readonly status: ReceiptStatus | null
  readonly shiftId: string | null
  readonly registerId: string | null
  readonly storeId: string
  readonly cashierId: string
  readonly partnerId: string | null
  readonly soldOn: string | null
  readonly soldAt: string
  readonly subtotal: string | null
  readonly discountTotal: string | null
  readonly taxTotal: string | null
  readonly total: string | null
  readonly ecrReceiptNo: string
  readonly ecrStatus: string
  readonly earchiveNo: string
  readonly originalId: string
  readonly giftCardId: string
  readonly approvedById: string
  readonly offline: boolean
  readonly offlineUuid: string
  readonly buyer: string
  readonly reviewNote: string
  readonly notes: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface ReceiptInput {
  readonly storeId: string
  readonly cashierId: string
  readonly notes?: string
  /** Özel alanlar: alan kodu → değer; verilirse zorunlu olanların hepsi denetlenir */
  readonly custom?: Readonly<Record<string, unknown>>
}

/** İzin: pos.receipt.read */
export const ListReceipts = defineQuery<Record<string, never>, ReceiptDto[]>('pos.list-receipts.v1')
/** İzin: pos.receipt.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageReceipts = defineQuery<{ readonly grid: PageRequest }, PageResult<ReceiptDto>>('pos.page-receipts.v1')
/** İzin: pos.receipt.read */
export const GetReceipt = defineQuery<{ readonly id: string }, ReceiptDto>('pos.get-receipt.v1')
/** İzin: pos.receipt.create */
export const CreateReceipt = defineCommand<ReceiptInput, ReceiptDto>('pos.create-receipt.v1')
/** İzin: pos.receipt.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateReceipt = defineCommand<
  ReceiptInput & { readonly id: string; readonly version: number },
  ReceiptDto
>('pos.update-receipt.v1')
/** İzin: pos.receipt.delete */
export const DeleteReceipt = defineCommand<{ readonly id: string }, void>('pos.delete-receipt.v1')
/** İzin: pos.receipt.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListReceiptLinkChoices = defineQuery<
  { readonly source: 'baseUser' | 'contactsPartner' },
  Array<{ readonly value: string; readonly label: string }>
>('pos.list-receipt-link-choices.v1')
export interface ReceiptTimelineItem {
  readonly icon: string
  readonly title: string
  readonly text: string
  /** İşlemi yapan; sistem işlemlerinde null */
  readonly by: string | null
  readonly at: string
}
/** İzin: pos.receipt.read. Kaydın geçmişi, en yeni önce. */
export const GetReceiptTimeline = defineQuery<{ readonly id: string }, ReceiptTimelineItem[]>('pos.get-receipt-timeline.v1')
/** İzin: pos.receipt.read. Şirketin özel alan tanımları ve kaydın değerleri. */
export const GetReceiptCustomFields = defineQuery<{ readonly id?: string }, { definitions: CustomFieldDefinition[]; values: CustomFieldValues }>(
  'pos.get-receipt-custom-fields.v1'
)
