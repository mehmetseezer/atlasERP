/**
 * Ölçüm aletleri: dışa aktarma (üreten: atlas make:entity).
 */
import { type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import {
  ExportInstruments,
  type InstrumentDto,
} from '../contracts/index.ts'
import { toInstrument } from './instrument.ts'
import type { InstrumentRow } from './rows.ts'

const EXPORT = { permission: 'quality.instrument.export' } as const

export function instrumentReportQueryHandlers(table: ScopedTable<InstrumentRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, InstrumentDto[]> = {
    query: ExportInstruments,
    access: EXPORT,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toInstrument)
    },
  }
  return [all]
}
