/**
 * Km okumaları: dışa aktarma (üreten: atlas make:entity).
 */
import { type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import {
  ExportOdometerLogs,
  type OdometerLogDto,
} from '../contracts/index.ts'
import { toOdometerLog, visibleOdometerLog, type OdometerLogRow } from './odometer-log.ts'

const EXPORT = { permission: 'fleet.odometer-log.export' } as const

export function odometerLogReportQueryHandlers(table: ScopedTable<OdometerLogRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, OdometerLogDto[]> = {
    query: ExportOdometerLogs,
    access: EXPORT,
    async handle(_input, ctx) {
      return ((await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleOdometerLog(ctx))).map(toOdometerLog)
    },
  }
  return [all]
}
