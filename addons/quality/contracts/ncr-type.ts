/** Uygunsuzluk türleri sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery } from '@atlas/sdk'

export interface NcrTypeDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly active: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface NcrTypeInput {
  readonly code: string
  readonly name: string
  readonly active?: boolean
}

/** İzin: quality.ncr-type.read */
export const ListNcrTypes = defineQuery<Record<string, never>, NcrTypeDto[]>('quality.list-ncr-types.v1')
/** İzin: quality.ncr-type.read */
export const GetNcrType = defineQuery<{ readonly id: string }, NcrTypeDto>('quality.get-ncr-type.v1')
/** İzin: quality.ncr-type.create */
export const CreateNcrType = defineCommand<NcrTypeInput, NcrTypeDto>('quality.create-ncr-type.v1')
/** İzin: quality.ncr-type.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateNcrType = defineCommand<
  NcrTypeInput & { readonly id: string; readonly version: number },
  NcrTypeDto
>('quality.update-ncr-type.v1')
/** İzin: quality.ncr-type.delete */
export const DeleteNcrType = defineCommand<{ readonly id: string }, void>('quality.delete-ncr-type.v1')

/** Modülle gelen hazır kayıtlar; "Hazır kayıtları ekle" düğmesi şirkette olmayanları ekler. */
export const DefaultNcrTypes: readonly NcrTypeInput[] = translated([
  { code: 'OLCU', name: 'Ölçü dışı', active: true },
  { code: 'GORUNUM', name: 'Görünüm kusuru', active: true },
  { code: 'MALZEME', name: 'Yanlış ya da uygunsuz malzeme', active: true },
  { code: 'MIKTAR', name: 'Eksik ya da fazla miktar', active: true },
  { code: 'AMBALAJ', name: 'Ambalaj hasarı', active: true },
  { code: 'ISLEV', name: 'Çalışmıyor', active: true },
  { code: 'BELGE', name: 'Belge ya da etiket hatası', active: true },
])
/** İzin: quality.ncr-type.create. Kodu kayıtlı olanlara dokunmaz. */
export const LoadDefaultNcrTypes = defineCommand<Record<string, never>, { readonly added: number }>('quality.load-default-ncr-types.v1')
