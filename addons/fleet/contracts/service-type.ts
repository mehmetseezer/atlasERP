/** Servis türleri sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery } from '@atlas/sdk'

export interface ServiceTypeDto {
  readonly id: string
  readonly code: string
  readonly name: string
  readonly intervalKm: number | null
  readonly intervalMonths: number | null
  readonly active: boolean
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface ServiceTypeInput {
  readonly code: string
  readonly name: string
  readonly intervalKm?: number
  readonly intervalMonths?: number
  readonly active?: boolean
}

/** İzin: fleet.service-type.read */
export const ListServiceTypes = defineQuery<Record<string, never>, ServiceTypeDto[]>('fleet.list-service-types.v1')
/** İzin: fleet.service-type.read */
export const GetServiceType = defineQuery<{ readonly id: string }, ServiceTypeDto>('fleet.get-service-type.v1')
/** İzin: fleet.service-type.create */
export const CreateServiceType = defineCommand<ServiceTypeInput, ServiceTypeDto>('fleet.create-service-type.v1')
/** İzin: fleet.service-type.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateServiceType = defineCommand<
  ServiceTypeInput & { readonly id: string; readonly version: number },
  ServiceTypeDto
>('fleet.update-service-type.v1')
/** İzin: fleet.service-type.delete */
export const DeleteServiceType = defineCommand<{ readonly id: string }, void>('fleet.delete-service-type.v1')

/** Modülle gelen hazır kayıtlar; "Hazır kayıtları ekle" düğmesi şirkette olmayanları ekler. */
export const DefaultServiceTypes: readonly ServiceTypeInput[] = translated([
  { code: 'BAKIM', name: 'Periyodik bakım', intervalKm: 15000, intervalMonths: 12, active: true },
  { code: 'LASTIK', name: 'Lastik değişimi', intervalMonths: 6, active: true },
  { code: 'FREN', name: 'Fren bakımı', active: true },
  { code: 'AKU', name: 'Akü değişimi', active: true },
  { code: 'ONARIM', name: 'Onarım', active: true },
])
/** İzin: fleet.service-type.create. Kodu kayıtlı olanlara dokunmaz. */
export const LoadDefaultServiceTypes = defineCommand<Record<string, never>, { readonly added: number }>('fleet.load-default-service-types.v1')
