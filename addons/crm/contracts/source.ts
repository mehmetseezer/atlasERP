/** Kaynaklar sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery } from '@atlas/sdk'

/** Tür seçenekleri */
export const SourceKindOptions = translated([
  { value: 'web', label: 'Web formu' },
  { value: 'fair', label: 'Fuar' },
  { value: 'phone', label: 'Telefon' },
  { value: 'campaign', label: 'Kampanya' },
  { value: 'referral', label: 'Referans' },
] as const)
export type SourceKind = (typeof SourceKindOptions)[number]['value']

export interface SourceDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly kind: SourceKind
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface SourceInput {
  readonly code: string
  readonly name: string
  readonly kind: SourceKind
}

/** İzin: crm.source.read */
export const ListSources = defineQuery<Record<string, never>, SourceDto[]>('crm.list-sources.v1')
/** İzin: crm.source.read */
export const GetSource = defineQuery<{ readonly id: string }, SourceDto>('crm.get-source.v1')
/** İzin: crm.source.create */
export const CreateSource = defineCommand<SourceInput, SourceDto>('crm.create-source.v1')
/** İzin: crm.source.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateSource = defineCommand<
  SourceInput & { readonly id: string; readonly version: number },
  SourceDto
>('crm.update-source.v1')
/** İzin: crm.source.delete */
export const DeleteSource = defineCommand<{ readonly id: string }, void>('crm.delete-source.v1')

/** Modülle gelen hazır kayıtlar; "Hazır kayıtları ekle" düğmesi şirkette olmayanları ekler. */
export const DefaultSources: readonly SourceInput[] = translated([
  { code: 'WEB', name: 'Web formu', kind: 'web' },
  { code: 'FUAR', name: 'Fuar', kind: 'fair' },
  { code: 'TEL', name: 'Telefon', kind: 'phone' },
  { code: 'KMP', name: 'Kampanya', kind: 'campaign' },
  { code: 'REF', name: 'Referans', kind: 'referral' },
])
/** İzin: crm.source.create. Kodu kayıtlı olanlara dokunmaz. */
export const LoadDefaultSources = defineCommand<Record<string, never>, { readonly added: number }>('crm.load-default-sources.v1')
