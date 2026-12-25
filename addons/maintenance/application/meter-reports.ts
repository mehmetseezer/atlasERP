/**
 * Sayaçlar: dışa aktarma (üreten: atlas make:entity).
 */
import { type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import {
  ExportMeters,
  type MeterDto,
} from '../contracts/index.ts'
import { toMeter, type MeterRow } from './meter.ts'

const EXPORT = { permission: 'maintenance.meter.export' } as const

export function meterReportQueryHandlers(table: ScopedTable<MeterRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, MeterDto[]> = {
    query: ExportMeters,
    access: EXPORT,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toMeter)
    },
  }
  return [all]
}
