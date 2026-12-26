/**
 * Personel belgeleri: dışa aktarma (üreten: atlas make:entity).
 */
import { type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import {
  ExportEmployeeDocuments,
  type EmployeeDocumentDto,
} from '../contracts/index.ts'
import { toEmployeeDocument, visibleEmployeeDocument, type EmployeeDocumentRow } from './employee-document.ts'
import type { PeopleTables } from './rows.ts'

const EXPORT = { permission: 'hr.employee-document.export' } as const

export function employeeDocumentReportQueryHandlers(people: PeopleTables, table: ScopedTable<EmployeeDocumentRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, EmployeeDocumentDto[]> = {
    query: ExportEmployeeDocuments,
    access: EXPORT,
    async handle(_input, ctx) {
      return ((await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleEmployeeDocument(ctx, people))).map(toEmployeeDocument)
    },
  }
  return [all]
}
