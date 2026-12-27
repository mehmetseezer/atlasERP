/**
 * Vardiya atamaları: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/shift-assignment-panels.ts, görünüm resources/views/shift-assignments/_panel.edge içindedir.
 */
import { dateText } from '@atlas/kernel'
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { toShiftAssignment, visibleShiftAssignment, type ShiftAssignmentRow } from './shift-assignment.ts'
import type { PeopleTables } from './rows.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { employeeId: 'employee_id' } as const
type PanelField = keyof typeof COLUMNS
export interface ShiftAssignmentPanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: hr.shift-assignment.read */
export const FindShiftAssignmentsForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, ShiftAssignmentPanelRow[]>(
  'hr.find-shift-assignments-for-panel.v1'
)

const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function shiftAssignmentPanelQueryHandlers(people: PeopleTables, table: ScopedTable<ShiftAssignmentRow>) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, ShiftAssignmentPanelRow[]> = {
    query: FindShiftAssignmentsForPanel,
    access: { permission: 'hr.shift-assignment.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(employeeId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input, ctx) {
      const found = ((await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']] })).filter(await visibleShiftAssignment(ctx, people))).slice(0, LIMIT)
      return (found).map(toShiftAssignment).map((d) => ({
        id: d.id,
        cells: [dmy(d.startDate), dmy(d.endDate), d.notes],
      }))
    },
  }
  return [rows]
}
