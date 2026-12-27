/** Km okumaları sözleşmeleri (üreten: atlas make:entity). */
import { translated } from '@atlas/kernel'
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

/** Kaynak seçenekleri */
export const OdometerLogSourceOptions = translated([
  { value: 'manual', label: 'Elle' },
  { value: 'fuel', label: 'Yakıt' },
  { value: 'service', label: 'Servis' },
  { value: 'assignment', label: 'Atama' },
] as const)
export type OdometerLogSource = (typeof OdometerLogSourceOptions)[number]['value']

export interface OdometerLogDto {
  readonly id: string
  readonly vehicleId: string
  readonly driverUserId: string | null
  readonly readOn: string
  readonly value: number
  readonly replaced: boolean
  readonly totalKm: number | null
  readonly source: OdometerLogSource | null
  readonly sourceId: string
  readonly note: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface OdometerLogInput {
  readonly vehicleId: string
  readonly readOn: string
  readonly value: number
  readonly replaced?: boolean
  readonly note?: string
}

/** İzin: fleet.odometer-log.read */
export const ListOdometerLogs = defineQuery<Record<string, never>, OdometerLogDto[]>('fleet.list-odometer-logs.v1')
/** İzin: fleet.odometer-log.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageOdometerLogs = defineQuery<{ readonly grid: PageRequest }, PageResult<OdometerLogDto>>('fleet.page-odometer-logs.v1')
/** İzin: fleet.odometer-log.read */
export const GetOdometerLog = defineQuery<{ readonly id: string }, OdometerLogDto>('fleet.get-odometer-log.v1')
/** İzin: fleet.odometer-log.create */
export const CreateOdometerLog = defineCommand<OdometerLogInput, OdometerLogDto>('fleet.create-odometer-log.v1')
/** İzin: fleet.odometer-log.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateOdometerLog = defineCommand<
  OdometerLogInput & { readonly id: string; readonly version: number },
  OdometerLogDto
>('fleet.update-odometer-log.v1')
/** İzin: fleet.odometer-log.delete */
export const DeleteOdometerLog = defineCommand<{ readonly id: string }, void>('fleet.delete-odometer-log.v1')
/** İzin: fleet.odometer-log.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListOdometerLogLinkChoices = defineQuery<
  { readonly source: 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('fleet.list-odometer-log-link-choices.v1')
