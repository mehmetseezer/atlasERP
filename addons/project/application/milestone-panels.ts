/**
 * Kilometre taşları: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/milestone-panels.ts, görünüm resources/views/milestones/_panel.edge içindedir.
 */
import { dateText, numberLocale } from '@atlas/kernel'
import { defineQuery, InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { MilestoneMachine } from '../contracts/index.ts'
import { toMilestone } from './milestone.ts'
import { visibleItem } from './access.ts'
import type { ProjectAppTables } from './rows.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { projectId: 'project_id' } as const
type PanelField = keyof typeof COLUMNS
export interface MilestonePanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: project.milestone.read */
export const FindMilestonesForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, MilestonePanelRow[]>(
  'project.find-milestones-for-panel.v1'
)

const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
const num = (v: string | null, digits: number) =>
  v === null ? '' : Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: digits, maximumFractionDigits: 4 })
/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function milestonePanelQueryHandlers(t: ProjectAppTables) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, MilestonePanelRow[]> = {
    query: FindMilestonesForPanel,
    access: { permission: 'project.milestone.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(projectId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input, ctx) {
      const found = (await t.milestones.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']] })).filter(await visibleItem(ctx, t)).slice(0, LIMIT)
      return (found).map(toMilestone).map((d) => ({
        id: d.id,
        cells: [d.name, dmy(d.dueDate), num(d.amount, 2), dmy(d.reachedOn), MilestoneMachine.states.find((s) => s.id === d.status)?.label ?? d.status],
      }))
    },
  }
  return [rows]
}
