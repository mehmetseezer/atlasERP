/**
 * Nakliyeciler: dışa aktarma (üreten: atlas make:entity).
 */
import { type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import {
  ExportCarriers,
  type CarrierDto,
} from '../contracts/index.ts'
import { toCarrier, type CarrierRow } from './carrier.ts'

const EXPORT = { permission: 'logistics.carrier.export' } as const

export function carrierReportQueryHandlers(table: ScopedTable<CarrierRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, CarrierDto[]> = {
    query: ExportCarriers,
    access: EXPORT,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toCarrier)
    },
  }
  return [all]
}
