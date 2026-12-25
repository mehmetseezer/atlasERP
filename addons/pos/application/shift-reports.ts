/**
 * Vardiyalar: dışa aktarma (üreten: atlas make:entity).
 */
import { type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import {
  ExportShifts,
  type ShiftDto,
} from '../contracts/index.ts'
import { toShift, visibleShift, type ShiftTeams, type ShiftRow } from './shift.ts'

const EXPORT = { permission: 'pos.shift.export' } as const

export function shiftReportQueryHandlers(table: ScopedTable<ShiftRow>, teams: ShiftTeams) {
  const all: QueryHandlerRegistration<Record<string, never>, ShiftDto[]> = {
    query: ExportShifts,
    access: EXPORT,
    async handle(_input, ctx) {
      return ((await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleShift(ctx, teams))).map(toShift)
    },
  }
  return [all]
}
