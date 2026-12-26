/**
 * Hakedişler: dışa aktarma (üreten: atlas make:entity).
 */
import { type QueryHandlerRegistration } from '@atlas/sdk'
import {
  ExportProgressBills,
  type ProgressBillDto,
} from '../contracts/index.ts'
import { visibleItem } from './access.ts'
import { toProgressBill } from './progress-bill.ts'
import type { ProjectAppTables } from './rows.ts'

const EXPORT = { permission: 'project.progress-bill.export' } as const

export function progressBillReportQueryHandlers(t: ProjectAppTables) {
  const table = t.progressBills
  const all: QueryHandlerRegistration<Record<string, never>, ProgressBillDto[]> = {
    query: ExportProgressBills,
    access: EXPORT,
    async handle(_input, ctx) {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleItem(ctx, t)).map(toProgressBill)
    },
  }
  return [all]
}
