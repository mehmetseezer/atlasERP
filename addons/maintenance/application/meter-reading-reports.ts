/**
 * Sayaç okumaları: dışa aktarma (üreten: atlas make:entity).
 */
import { type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import {
  ExportMeterReadings,
  type MeterReadingDto,
} from '../contracts/index.ts'
import { toMeterReading, type MeterReadingRow } from './meter-reading.ts'

const EXPORT = { permission: 'maintenance.meter-reading.export' } as const

export function meterReadingReportQueryHandlers(table: ScopedTable<MeterReadingRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, MeterReadingDto[]> = {
    query: ExportMeterReadings,
    access: EXPORT,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toMeterReading)
    },
  }
  return [all]
}
