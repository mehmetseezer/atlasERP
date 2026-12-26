/**
 * Vardiya atamaları: dışa aktarma (üreten: atlas make:entity).
 */
import { type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import {
  ExportShiftAssignments,
  type ShiftAssignmentDto,
} from '../contracts/index.ts'
import { toShiftAssignment, visibleShiftAssignment, type ShiftAssignmentRow } from './shift-assignment.ts'
import type { PeopleTables } from './rows.ts'

const EXPORT = { permission: 'hr.shift-assignment.export' } as const

export function shiftAssignmentReportQueryHandlers(people: PeopleTables, table: ScopedTable<ShiftAssignmentRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, ShiftAssignmentDto[]> = {
    query: ExportShiftAssignments,
    access: EXPORT,
    async handle(_input, ctx) {
      return ((await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleShiftAssignment(ctx, people))).map(toShiftAssignment)
    },
  }
  return [all]
}
