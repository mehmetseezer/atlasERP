/**
 * Satış hedefleri: dışa aktarma (üreten: atlas make:entity).
 */
import { type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import {
  ExportTargets,
  type TargetDto,
} from '../contracts/index.ts'
import { toTarget, type TargetRow } from './target.ts'

const EXPORT = { permission: 'sales.target.export' } as const

export function targetReportQueryHandlers(table: ScopedTable<TargetRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, TargetDto[]> = {
    query: ExportTargets,
    access: EXPORT,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toTarget)
    },
  }
  return [all]
}
