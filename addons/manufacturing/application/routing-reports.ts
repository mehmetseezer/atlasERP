/**
 * Rotalar: dışa aktarma (üreten: atlas make:entity).
 */
import { type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import {
  ExportRoutings,
  type RoutingDto,
} from '../contracts/index.ts'
import { toRouting, type RoutingRow } from './routing.ts'

const EXPORT = { permission: 'manufacturing.routing.export' } as const

export function routingReportQueryHandlers(table: ScopedTable<RoutingRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, RoutingDto[]> = {
    query: ExportRoutings,
    access: EXPORT,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toRouting)
    },
  }
  return [all]
}
