/**
 * Satış ekipleri: dışa aktarma (üreten: atlas make:entity).
 */
import { type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import {
  ExportTeams,
  type TeamDto,
} from '../contracts/index.ts'
import { toTeam, type TeamRow } from './team.ts'

const EXPORT = { permission: 'sales.team.export' } as const

export function teamReportQueryHandlers(table: ScopedTable<TeamRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, TeamDto[]> = {
    query: ExportTeams,
    access: EXPORT,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toTeam)
    },
  }
  return [all]
}
