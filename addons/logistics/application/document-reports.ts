/**
 * Belgeler: dışa aktarma (üreten: atlas make:entity).
 */
import { type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import {
  ExportDocuments,
  type DocumentDto,
} from '../contracts/index.ts'
import { toDocument, type DocumentRow } from './document.ts'

const EXPORT = { permission: 'logistics.document.export' } as const

export function documentReportQueryHandlers(table: ScopedTable<DocumentRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, DocumentDto[]> = {
    query: ExportDocuments,
    access: EXPORT,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toDocument)
    },
  }
  return [all]
}
