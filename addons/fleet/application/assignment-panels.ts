/**
 * Sürücü atamaları: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/assignment-panels.ts, görünüm resources/views/assignments/_panel.edge içindedir.
 */
import { dateText } from '@atlas/kernel'
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { toAssignment, visibleAssignment, type AssignmentRow } from './assignment.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { vehicleId: 'vehicle_id', driverId: 'driver_id' } as const
type PanelField = keyof typeof COLUMNS
export interface AssignmentPanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: fleet.assignment.read */
export const FindAssignmentsForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, AssignmentPanelRow[]>(
  'fleet.find-assignments-for-panel.v1'
)

const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function assignmentPanelQueryHandlers(table: ScopedTable<AssignmentRow>) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, AssignmentPanelRow[]> = {
    query: FindAssignmentsForPanel,
    access: { permission: 'fleet.assignment.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(vehicleId|driverId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input, ctx) {
      const found = ((await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']] })).filter(await visibleAssignment(ctx))).slice(0, LIMIT)
      return (found).map(toAssignment).map((d) => ({
        id: d.id,
        cells: [dmy(d.startsOn), String(d.startKm ?? ''), dmy(d.endsOn), String(d.endKm ?? '')],
      }))
    },
  }
  return [rows]
}
