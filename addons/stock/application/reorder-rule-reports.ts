/**
 * Yeniden sipariş kuralları: dışa aktarma (üreten: atlas make:entity).
 */
import { type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import {
  ExportReorderRules,
  type ReorderRuleDto,
} from '../contracts/index.ts'
import { toReorderRule, type ReorderRuleRow } from './reorder-rule.ts'

const EXPORT = { permission: 'stock.reorder-rule.export' } as const

export function reorderRuleReportQueryHandlers(table: ScopedTable<ReorderRuleRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, ReorderRuleDto[]> = {
    query: ExportReorderRules,
    access: EXPORT,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toReorderRule)
    },
  }
  return [all]
}
