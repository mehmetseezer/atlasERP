/**
 * Planlama kuralları: dışa aktarma (üreten: atlas make:entity).
 */
import { type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import {
  ExportPlanningRules,
  type PlanningRuleDto,
} from '../contracts/index.ts'
import { toPlanningRule, type PlanningRuleRow } from './planning-rule.ts'

const EXPORT = { permission: 'manufacturing.planning-rule.export' } as const

export function planningRuleReportQueryHandlers(table: ScopedTable<PlanningRuleRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, PlanningRuleDto[]> = {
    query: ExportPlanningRules,
    access: EXPORT,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toPlanningRule)
    },
  }
  return [all]
}
