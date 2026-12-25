/** Sayaç okumaları sözleşmeleri (üreten: atlas make:entity). */
import { defineCommand, defineQuery, type PageRequest, type PageResult } from '@atlas/sdk'

export interface MeterReadingDto {
  readonly id: string
  readonly meterId: string
  readonly readOn: string
  readonly value: string
  readonly replaced: boolean
  readonly totalAfter: string | null
  readonly note: string
  readonly version: number
  readonly createdAt: string
  readonly updatedAt: string
}

export interface MeterReadingInput {
  readonly meterId: string
  readonly readOn: string
  readonly value: string
  readonly replaced?: boolean
  readonly note?: string
}

/** İzin: maintenance.meter-reading.read */
export const ListMeterReadings = defineQuery<Record<string, never>, MeterReadingDto[]>('maintenance.list-meter-readings.v1')
/** İzin: maintenance.meter-reading.read. Liste ekranının bir sayfası; süzgeç ve sıralama veritabanında uygulanır. */
export const PageMeterReadings = defineQuery<{ readonly grid: PageRequest }, PageResult<MeterReadingDto>>('maintenance.page-meter-readings.v1')
/** İzin: maintenance.meter-reading.read */
export const GetMeterReading = defineQuery<{ readonly id: string }, MeterReadingDto>('maintenance.get-meter-reading.v1')
/** İzin: maintenance.meter-reading.create */
export const CreateMeterReading = defineCommand<MeterReadingInput, MeterReadingDto>('maintenance.create-meter-reading.v1')
/** İzin: maintenance.meter-reading.update. Eşzamanlı düzenlemeye karşı version zorunludur. */
export const UpdateMeterReading = defineCommand<
  MeterReadingInput & { readonly id: string; readonly version: number },
  MeterReadingDto
>('maintenance.update-meter-reading.v1')
/** İzin: maintenance.meter-reading.delete */
export const DeleteMeterReading = defineCommand<{ readonly id: string }, void>('maintenance.delete-meter-reading.v1')
