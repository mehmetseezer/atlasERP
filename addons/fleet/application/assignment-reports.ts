/**
 * Sürücü atamaları: dışa aktarma (üreten: atlas make:entity).
 */
import { type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import {
  ExportAssignments,
  type AssignmentDto,
} from '../contracts/index.ts'
import { toAssignment, visibleAssignment, type AssignmentRow } from './assignment.ts'

const EXPORT = { permission: 'fleet.assignment.export' } as const

export function assignmentReportQueryHandlers(table: ScopedTable<AssignmentRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, AssignmentDto[]> = {
    query: ExportAssignments,
    access: EXPORT,
    async handle(_input, ctx) {
      return ((await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleAssignment(ctx))).map(toAssignment)
    },
  }
  return [all]
}
