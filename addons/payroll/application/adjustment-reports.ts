/**
 * Değişken girişler: dışa aktarma (üreten: atlas make:entity).
 */
import { type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import {
  ExportAdjustments,
  type AdjustmentDto,
} from '../contracts/index.ts'
import { toAdjustment, type AdjustmentRow } from './adjustment.ts'

const EXPORT = { permission: 'payroll.adjustment.export' } as const

export function adjustmentReportQueryHandlers(table: ScopedTable<AdjustmentRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, AdjustmentDto[]> = {
    query: ExportAdjustments,
    access: EXPORT,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toAdjustment)
    },
  }
  return [all]
}
