/**
 * İş merkezleri: dışa aktarma (üreten: atlas make:entity).
 */
import { type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import {
  ExportWorkcenters,
  type WorkcenterDto,
} from '../contracts/index.ts'
import { toWorkcenter, type WorkcenterRow } from './workcenter.ts'

const EXPORT = { permission: 'manufacturing.workcenter.export' } as const

export function workcenterReportQueryHandlers(table: ScopedTable<WorkcenterRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, WorkcenterDto[]> = {
    query: ExportWorkcenters,
    access: EXPORT,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toWorkcenter)
    },
  }
  return [all]
}
