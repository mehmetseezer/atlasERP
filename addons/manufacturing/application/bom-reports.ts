/**
 * Ürün reçeteleri: dışa aktarma (üreten: atlas make:entity).
 */
import { type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import {
  ExportBoms,
  type BomDto,
} from '../contracts/index.ts'
import { toBom, type BomRow } from './bom.ts'

const EXPORT = { permission: 'manufacturing.bom.export' } as const

export function bomReportQueryHandlers(table: ScopedTable<BomRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, BomDto[]> = {
    query: ExportBoms,
    access: EXPORT,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toBom)
    },
  }
  return [all]
}
