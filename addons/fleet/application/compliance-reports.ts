/**
 * Yasal takip: dışa aktarma (üreten: atlas make:entity).
 */
import { type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import {
  ExportCompliances,
  type ComplianceDto,
} from '../contracts/index.ts'
import { toCompliance, visibleCompliance, type ComplianceRow } from './compliance.ts'

const EXPORT = { permission: 'fleet.compliance.export' } as const

export function complianceReportQueryHandlers(table: ScopedTable<ComplianceRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, ComplianceDto[]> = {
    query: ExportCompliances,
    access: EXPORT,
    async handle(_input, ctx) {
      return ((await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleCompliance(ctx))).map(toCompliance)
    },
  }
  return [all]
}
