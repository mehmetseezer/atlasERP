/** Kayıp nedenleri sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery } from '@atlas/sdk'

export interface LostReasonDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly isActive: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface LostReasonInput {
  readonly code: string
  readonly name: string
  readonly isActive?: boolean
}

/** İzin: crm.lost-reason.read */
export const ListLostReasons = defineQuery<Record<string, never>, LostReasonDto[]>('crm.list-lost-reasons.v1')
/** İzin: crm.lost-reason.read */
export const GetLostReason = defineQuery<{ readonly id: string }, LostReasonDto>('crm.get-lost-reason.v1')
/** İzin: crm.lost-reason.create */
export const CreateLostReason = defineCommand<LostReasonInput, LostReasonDto>('crm.create-lost-reason.v1')
/** İzin: crm.lost-reason.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateLostReason = defineCommand<
  LostReasonInput & { readonly id: string; readonly version: number },
  LostReasonDto
>('crm.update-lost-reason.v1')
/** İzin: crm.lost-reason.delete */
export const DeleteLostReason = defineCommand<{ readonly id: string }, void>('crm.delete-lost-reason.v1')

/** Modülle gelen hazır kayıtlar; "Hazır kayıtları ekle" düğmesi şirkette olmayanları ekler. */
export const DefaultLostReasons: readonly LostReasonInput[] = translated([
  { code: 'FIYAT', name: 'Fiyat yüksek', isActive: true },
  { code: 'RAKIP', name: 'Rakip seçildi', isActive: true },
  { code: 'ZAMAN', name: 'Zamanlama uymadı', isActive: true },
  { code: 'VAZGECTI', name: 'Müşteri vazgeçti', isActive: true },
])
/** İzin: crm.lost-reason.create. Kodu kayıtlı olanlara dokunmaz. */
export const LoadDefaultLostReasons = defineCommand<Record<string, never>, { readonly added: number }>('crm.load-default-lost-reasons.v1')
