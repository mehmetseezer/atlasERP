/**
 * Görevler: başka modülün ekranındaki panelin satırları (üreten: atlas make:entity). Yuvaya katkı
 * infrastructure/adapters/task-panels.ts, görünüm resources/views/tasks/_panel.edge içindedir.
 */
import { dateText } from '@atlas/kernel'
import { defineQuery, InputReader, type QueryHandlerRegistration, type ScopedTable } from '@atlas/sdk'
import { TaskPriorityOptions } from '../contracts/index.ts'
import { toTask } from './task.ts'
import { visibleTask } from './access.ts'
import type { AccessTables, TaskRow } from './rows.ts'

/** Panelin eşleştiği alanlar */
const COLUMNS = { projectId: 'project_id' } as const
type PanelField = keyof typeof COLUMNS
export interface TaskPanelRow {
  readonly id: string
  readonly cells: readonly string[]
}
/** İzin: project.task.read */
export const FindTasksForPanel = defineQuery<{ readonly field: PanelField; readonly value: string }, TaskPanelRow[]>(
  'project.find-tasks-for-panel.v1'
)

const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
/** Panelde en çok bu kadar kayıt görünür; en yeniler önce. */
const LIMIT = 20

export function taskPanelQueryHandlers(t: AccessTables & { readonly tasks: ScopedTable<TaskRow> }) {
  const table = t.tasks
  const rows: QueryHandlerRegistration<{ field: PanelField; value: string }, TaskPanelRow[]> = {
    query: FindTasksForPanel,
    access: { permission: 'project.task.read' },
    validate(input) {
      const r = new InputReader(input)
      const field = r.text('field', { required: true, pattern: /^(projectId)$/ }) ?? ''
      const value = r.text('value', { required: true, max: 200 }) ?? ''
      r.done()
      return { field: field as PanelField, value }
    },
    async handle(input, ctx) {
      const found = ((await table.find({ [COLUMNS[input.field]]: input.value }, { orderBy: [['created_at', 'desc']] })).filter(await visibleTask(ctx, t))).slice(0, LIMIT)
      return (found).map(toTask).map((d) => ({
        id: d.id,
        cells: [d.number, d.name, TaskPriorityOptions.find((o) => o.value === d.priority)?.label ?? '', dmy(d.plannedStart)],
      }))
    },
  }
  return [rows]
}
