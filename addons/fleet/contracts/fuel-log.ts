/** Yakıt kayıtları sözleşmeleri (üreten: atlas make:entity). */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

export interface FuelLogDto {
  readonly id: string
  readonly number: string
  readonly vehicleId: string
  readonly driverId: string | null
  readonly driverUserId: string | null
  readonly fueledOn: string
  readonly liters: string
  readonly amount: string
  readonly odometer: number | null
  readonly fullTank: boolean
  readonly station: string
  readonly vendorId: string
  readonly cardNo: string
  readonly receiptNo: string
  readonly consumption: string | null
  readonly billId: string
  readonly note: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface FuelLogInput {
  readonly vehicleId: string
  readonly fueledOn: string
  readonly liters: string
  readonly amount: string
  readonly odometer?: number
  readonly fullTank?: boolean
  readonly station?: string
  readonly vendorId?: string
  readonly cardNo?: string
  readonly receiptNo?: string
  readonly note?: string
}

/** İzin: fleet.fuel-log.read */
export const ListFuelLogs = defineQuery<Record<string, never>, FuelLogDto[]>('fleet.list-fuel-logs.v1')
/** İzin: fleet.fuel-log.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageFuelLogs = defineQuery<{ readonly grid: PageRequest }, PageResult<FuelLogDto>>('fleet.page-fuel-logs.v1')
/** İzin: fleet.fuel-log.read */
export const GetFuelLog = defineQuery<{ readonly id: string }, FuelLogDto>('fleet.get-fuel-log.v1')
/** İzin: fleet.fuel-log.create */
export const CreateFuelLog = defineCommand<FuelLogInput, FuelLogDto>('fleet.create-fuel-log.v1')
/** İzin: fleet.fuel-log.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateFuelLog = defineCommand<
  FuelLogInput & { readonly id: string; readonly version: number },
  FuelLogDto
>('fleet.update-fuel-log.v1')
/** İzin: fleet.fuel-log.delete */
export const DeleteFuelLog = defineCommand<{ readonly id: string }, void>('fleet.delete-fuel-log.v1')
/** İzin: fleet.fuel-log.read. Başka modüldeki bağlı kayıtların seçim listesi. */
export const ListFuelLogLinkChoices = defineQuery<
  { readonly source: 'baseUser' },
  Array<{ readonly value: string; readonly label: string }>
>('fleet.list-fuel-log-link-choices.v1')
