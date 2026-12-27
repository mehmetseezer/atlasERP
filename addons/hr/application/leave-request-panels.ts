/**
 * İzin talepleri: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/leave-request-panels.ts, görünüm resources/views/leave-requests/_panel.edge içindedir.
 */
import { __ } from '@atlas/kernel'
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { LeaveRequestMachine } from '../contracts/index.ts'
import { toLeaveRequest, type LeaveRequestRow } from './leave-request.ts'
import { visibleLeaveRequest } from './people.ts'
import type { PeopleTables } from './rows.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { employeeId: 'employee_id' } as const
type PanelField = keyof typeof COLUMNS
export interface LeaveRequestPanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: hr.leave-request.read */
export const FindLeaveRequestsForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, LeaveRequestPanelRow[]>(
  'hr.find-leave-requests-for-panel.v1'
)

const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')
/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function leaveRequestPanelQueryHandlers(t: PeopleTables & { readonly leaveRequests: ScopedTable<LeaveRequestRow> }) {
  const table = t.leaveRequests
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, LeaveRequestPanelRow[]> = {
    query: FindLeaveRequestsForPanel,
    access: { permission: 'hr.leave-request.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(employeeId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input, ctx) {
      const found = ((await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']] })).filter(await visibleLeaveRequest(ctx, t))).slice(0, LIMIT)
      return (found).map(toLeaveRequest).map((d) => ({
        id: d.id,
        cells: [d.number, dmy(d.startDate), dmy(d.endDate), d.halfDay ? __('Evet') : __('Hayır'), LeaveRequestMachine.states.find((s) => s.id === d.status)?.label ?? d.status],
      }))
    },
  }
  return [rows]
}
