/**
 * Hakedişler: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/progress-bill-panels.ts, görünüm resources/views/progress-bills/_panel.edge içindedir.
 */
import { dateText, numberLocale } from '@atlas/kernel'
import { defineQuery, InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { ProgressBillMachine } from '../contracts/index.ts'
import { toProgressBill } from './progress-bill.ts'
import { visibleItem } from './access.ts'
import type { ProjectAppTables } from './rows.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { projectId: 'project_id' } as const
type PanelField = keyof typeof COLUMNS
export interface ProgressBillPanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: project.progress-bill.read */
export const FindProgressBillsForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, ProgressBillPanelRow[]>(
  'project.find-progress-bills-for-panel.v1'
)

const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
const num = (v: string | null, digits: number) =>
  v === null ? '' : Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: digits, maximumFractionDigits: 4 })
/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function progressBillPanelQueryHandlers(t: ProjectAppTables) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, ProgressBillPanelRow[]> = {
    query: FindProgressBillsForPanel,
    access: { permission: 'project.progress-bill.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(projectId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input, ctx) {
      const found = (await t.progressBills.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']] })).filter(await visibleItem(ctx, t)).slice(0, LIMIT)
      return (found).map(toProgressBill).map((d) => ({
        id: d.id,
        cells: [d.number, dmy(d.periodEnd), num(d.progressPercent, 0), num(d.contractAmount, 2), ProgressBillMachine.states.find((s) => s.id === d.status)?.label ?? d.status],
      }))
    },
  }
  return [rows]
}
