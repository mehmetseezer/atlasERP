/**
 * Görev bağımlılıkları: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/task-link-panels.ts, görünüm resources/views/task-links/_panel.edge içindedir.
 */
import { defineQuery, InputReader, type QueryHandlerRegistration } from '@atlas/sdk'
import { toTaskLink } from './task-link.ts'
import { visibleItem } from './access.ts'
import type { ProjectAppTables } from './rows.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { toTaskId: 'to_task_id' } as const
type PanelField = keyof typeof COLUMNS
export interface TaskLinkPanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: project.task-link.read */
export const FindTaskLinksForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, TaskLinkPanelRow[]>(
  'project.find-task-links-for-panel.v1'
)

/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function taskLinkPanelQueryHandlers(t: ProjectAppTables) {
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, TaskLinkPanelRow[]> = {
    query: FindTaskLinksForPanel,
    access: { permission: 'project.task-link.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(toTaskId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input, ctx) {
      const found = (await t.taskLinks.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']] })).filter(await visibleItem(ctx, t)).slice(0, LIMIT)
      return (found).map(toTaskLink).map((d) => ({
        id: d.id,
        cells: [String(d.lagDays ?? '')],
      }))
    },
  }
  return [rows]
}
