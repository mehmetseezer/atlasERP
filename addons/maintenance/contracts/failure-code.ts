/** Arıza kodları sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery } from '@atlas/sdk'

/** Sınıf seçenekleri */
export const FailureCodeCategoryOptions = translated([
  { value: 'mechanical', label: 'Mekanik' },
  { value: 'electrical', label: 'Elektrik' },
  { value: 'hydraulic', label: 'Hidrolik ve pnömatik' },
  { value: 'software', label: 'Yazılım ve kontrol' },
  { value: 'operator', label: 'Kullanım' },
  { value: 'other', label: 'Diğer' },
] as const)
export type FailureCodeCategory = (typeof FailureCodeCategoryOptions)[number]['value']

export interface FailureCodeDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly category: FailureCodeCategory
  readonly active: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface FailureCodeInput {
  readonly code: string
  readonly name: string
  readonly category: FailureCodeCategory
  readonly active?: boolean
}

/** İzin: maintenance.failure-code.read */
export const ListFailureCodes = defineQuery<Record<string, never>, FailureCodeDto[]>('maintenance.list-failure-codes.v1')
/** İzin: maintenance.failure-code.read */
export const GetFailureCode = defineQuery<{ readonly id: string }, FailureCodeDto>('maintenance.get-failure-code.v1')
/** İzin: maintenance.failure-code.create */
export const CreateFailureCode = defineCommand<FailureCodeInput, FailureCodeDto>('maintenance.create-failure-code.v1')
/** İzin: maintenance.failure-code.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateFailureCode = defineCommand<
  FailureCodeInput & { readonly id: string; readonly version: number },
  FailureCodeDto
>('maintenance.update-failure-code.v1')
/** İzin: maintenance.failure-code.delete */
export const DeleteFailureCode = defineCommand<{ readonly id: string }, void>('maintenance.delete-failure-code.v1')

/** Modülle gelen hazır kayıtlar; "Hazır kayıtları ekle" düğmesi şirkette olmayanları ekler. */
export const DefaultFailureCodes: readonly FailureCodeInput[] = translated([
  { code: 'RULMAN', name: 'Rulman arızası', category: 'mechanical', active: true },
  { code: 'KAYIS', name: 'Kayış ya da zincir kopması', category: 'mechanical', active: true },
  { code: 'YAG', name: 'Yağ kaçağı', category: 'mechanical', active: true },
  { code: 'MOTOR', name: 'Motor arızası', category: 'electrical', active: true },
  { code: 'SENSOR', name: 'Sensör arızası', category: 'electrical', active: true },
  { code: 'PANO', name: 'Elektrik panosu arızası', category: 'electrical', active: true },
  { code: 'HAVA', name: 'Hava ya da hidrolik kaçağı', category: 'hydraulic', active: true },
  { code: 'PLC', name: 'Kontrol sistemi hatası', category: 'software', active: true },
  { code: 'KULLANIM', name: 'Hatalı kullanım', category: 'operator', active: true },
])
/** İzin: maintenance.failure-code.create. Kodu kayıtlı olanlara dokunmaz. */
export const LoadDefaultFailureCodes = defineCommand<Record<string, never>, { readonly added: number }>('maintenance.load-default-failure-codes.v1')
