/**
 * Bakım planları: dışa aktarma (üreten: atlas make:entity).
 */
import { type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import {
  ExportPlans,
  type PlanDto,
} from '../contracts/index.ts'
import { toPlan, type PlanRow } from './plan.ts'

const EXPORT = { permission: 'maintenance.plan.export' } as const

export function planReportQueryHandlers(table: ScopedTable<PlanRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, PlanDto[]> = {
    query: ExportPlans,
    access: EXPORT,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toPlan)
    },
  }
  return [all]
}
