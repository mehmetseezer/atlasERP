/**
 * Avanslar: dışa aktarma (üreten: atlas make:entity).
 */
import { type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import {
  ExportAdvances,
  type AdvanceDto,
} from '../contracts/index.ts'
import { toAdvance, type AdvanceRow } from './advance.ts'

const EXPORT = { permission: 'payroll.advance.export' } as const

export function advanceReportQueryHandlers(table: ScopedTable<AdvanceRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, AdvanceDto[]> = {
    query: ExportAdvances,
    access: EXPORT,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toAdvance)
    },
  }
  return [all]
}
