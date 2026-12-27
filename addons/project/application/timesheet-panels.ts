/**
 * Zaman kayıtları: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/timesheet-panels.ts, görünüm resources/views/timesheets/_panel.edge içindedir.
 */
import { __, dateText, numberLocale } from '@atlas/kernel'
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { TimesheetMachine } from '../contracts/index.ts'
import { toTimesheet } from './timesheet.ts'
import { visibleTimesheet } from './access.ts'
import type { AccessTables, TimesheetRow } from './rows.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { projectId: 'project_id', taskId: 'task_id' } as const
type PanelField = keyof typeof COLUMNS
export interface TimesheetPanelRow {
  readonly id: string
  readonly userId: string
  readonly cells: readonly string[]
}
/** İzin: project.timesheet.read */
export const FindTimesheetsForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, TimesheetPanelRow[]>(
  'project.find-timesheets-for-panel.v1'
)

const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
const num = (v: string | null, digits: number) =>
  v === null ? '' : Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: digits, maximumFractionDigits: 4 })
/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function timesheetPanelQueryHandlers(t: AccessTables & { readonly timesheets: ScopedTable<TimesheetRow> }) {
  const table = t.timesheets
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, TimesheetPanelRow[]> = {
    query: FindTimesheetsForPanel,
    access: { permission: 'project.timesheet.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(projectId|taskId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input, ctx) {
      const found = ((await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']] })).filter(await visibleTimesheet(ctx, t))).slice(0, LIMIT)
      return (found).map(toTimesheet).map((d) => ({
        id: d.id,
        userId: d.userId,
        cells: [dmy(d.workDate), num(d.hours, 0), d.billable ? __('Evet') : __('Hayır'), d.description, TimesheetMachine.states.find((s) => s.id === d.status)?.label ?? d.status],
      }))
    },
  }
  return [rows]
}
