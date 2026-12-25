/** Servisler sözleşmeleri (üreten: atlas make:entity). */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

export interface ServiceDto {
  readonly id: string
  readonly number: string
  readonly vehicleId: string
  readonly driverUserId: string | null
  readonly typeId: string
  readonly doneOn: string
  readonly odometer: number | null
  readonly vendorId: string
  readonly cost: string | null
  readonly description: string
  readonly nextDueKm: number | null
  readonly nextDueOn: string | null
  readonly remindedOn: string | null
  readonly billId: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface ServiceInput {
  readonly vehicleId: string
  readonly typeId: string
  readonly doneOn: string
  readonly odometer?: number
  readonly vendorId?: string
  readonly cost?: string
  readonly description?: string
  readonly nextDueKm?: number
  readonly nextDueOn?: string
}

/** İzin: fleet.service.read */
export const ListServices = defineQuery<Record<string, never>, ServiceDto[]>('fleet.list-services.v1')
/** İzin: fleet.service.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageServices = defineQuery<{ readonly grid: PageRequest }, PageResult<ServiceDto>>('fleet.page-services.v1')
/** İzin: fleet.service.read */
export const GetService = defineQuery<{ readonly id: string }, ServiceDto>('fleet.get-service.v1')
/** İzin: fleet.service.create */
export const CreateService = defineCommand<ServiceInput, ServiceDto>('fleet.create-service.v1')
/** İzin: fleet.service.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateService = defineCommand<
  ServiceInput & { readonly id: string; readonly version: number },
  ServiceDto
>('fleet.update-service.v1')
/** İzin: fleet.service.delete */
export const DeleteService = defineCommand<{ readonly id: string }, void>('fleet.delete-service.v1')
/** İzin: fleet.service.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListServiceLinkChoices = defineQuery<
  { readonly source: 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('fleet.list-service-link-choices.v1')
