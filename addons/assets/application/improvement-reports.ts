/**
 * Değer artışları: dışa aktarma (üreten: atlas make:entity).
 */
import { type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import {
  ExportImprovements,
  type ImprovementDto,
} from '../contracts/index.ts'
import { toImprovement, type ImprovementRow } from './improvement.ts'

const EXPORT = { permission: 'assets.improvement.export' } as const

export function improvementReportQueryHandlers(table: ScopedTable<ImprovementRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, ImprovementDto[]> = {
    query: ExportImprovements,
    access: EXPORT,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toImprovement)
    },
  }
  return [all]
}
