/**
 * Görevler: dışa aktarma ve raporlar (üreten: atlas make:entity).
 * Hesaplanan ölçüler (kâr, yaş gibi) RULES içindeki `totals` işlevlerine elle eklenir.
 */
import { __ } from '@atlas/kernel'
import { InputReader, reportCuts, summarize, type QueryHandlerRegistration, type ReportValue, type ScopedTable, type TableWhere } from '@atlas/sdk'
import {
  ExportTasks,
  ExportTaskReport,
  RunTaskReport,
  type TaskDto,
  type TaskReportDto,
  type TaskReportId,
  type TaskReportInput,
} from '../contracts/index.ts'
import { toTask } from './task.ts'
import { visibleTask } from './access.ts'
import type { AccessTables, TaskRow } from './rows.ts'

const EXPORT = { permission: 'project.task.export' } as const
const REPORT = { permission: 'project.task.report' } as const
const DATE = /^\d{4}-\d{2}-\d{2}$/

interface Rule {
  /** Dönemin baktığı gün: YYYY-AA-GG ya da '' */
  readonly date: (d: TaskDto) => string
  readonly filters: Readonly<Record<string, (value: string) => TableWhere<TaskRow>>>
  readonly groups: Readonly<Record<string, (d: TaskDto) => string>>
  readonly totals: Readonly<Record<string, (d: TaskDto) => ReportValue>>
}
const RULES: Readonly<Record<TaskReportId, Rule>> = {
  'summary': {
    date: (d) => d.plannedEnd ?? '',
    filters: {
      projectId: (v) => ({ project_id: v }),
      assigneeId: (v) => ({ assignee_id: v }),
      statusId: (v) => ({ status_id: v }),
      priority: (v) => ({ priority: v }),
    },
    groups: {
      projectId: (d) => d.projectId,
      assigneeId: (d) => d.assigneeId ?? '',
      statusId: (d) => d.statusId ?? '',
      priority: (d) => d.priority,
      month: (d) => (d.plannedEnd ?? '').slice(0, 7),
    },
    totals: {
      estimateHours: (d) => d.estimateHours,
    },
  },
}

function readInput(input: unknown): TaskReportInput {
  const r = new InputReader(input)
  const report = (r.text('report', { required: true, pattern: /^(summary)$/ }) ?? '') as TaskReportId
  const from = r.text('from', { max: 10, pattern: DATE })
  const to = r.text('to', { max: 10, pattern: DATE })
  const group = r.text('group', { max: 60 })
  const split = r.text('split', { max: 60 })
  // Rapor geçersizse öbür girdiler onun kurallarıyla denetlenemez.
  r.done()
  const rule = RULES[report]
  if (group && !Object.hasOwn(rule.groups, group)) r.issues.push({ path: 'group', message: __('bu raporda böyle bir gruplama yok') })
  if (split && (!group || split === group || !Object.hasOwn(rule.groups, split))) r.issues.push({ path: 'split', message: __('bu gruplamayla kullanılamaz') })
  const nested = r.nested('filters')
  const filters: Record<string, string> = {}
  for (const name of Object.keys(rule.filters)) {
    const value = nested.text(name)
    if (value) filters[name] = value
  }
  r.absorb('filters', nested)
  r.done()
  return { report, ...(from ? { from } : {}), ...(to ? { to } : {}), ...(group ? { group } : {}), ...(split ? { split } : {}), filters }
}

export function taskReportQueryHandlers(t: AccessTables & { readonly tasks: ScopedTable<TaskRow> }) {
  const table = t.tasks
  const all: QueryHandlerRegistration<Record<string, never>, TaskDto[]> = {
    query: ExportTasks,
    access: EXPORT,
    async handle(_input, ctx) {
      return ((await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleTask(ctx, t))).map(toTask)
    },
  }
  async function run(input: TaskReportInput, ctx: Parameters<typeof visibleTask>[0]): Promise<TaskReportDto> {
    const rule = RULES[input.report]
    const where: TableWhere<TaskRow> = {}
    for (const [name, value] of Object.entries(input.filters ?? {})) Object.assign(where, rule.filters[name]!(value))
    const found = ((await table.find(where, { orderBy: [['created_at', 'desc']] })).filter(await visibleTask(ctx, t))).map(toTask)
    const { from = '', to = '9999-12-31' } = input
    const records = input.from || input.to ? found.filter((d) => rule.date(d) && rule.date(d) >= from && rule.date(d) <= to) : found
    const { groups, total } = summarize(records, { group: input.group ? rule.groups[input.group] : undefined, totals: rule.totals })
    return { groups, ...reportCuts(records, rule, input), records: input.group ? [] : records, total }
  }
  const report: QueryHandlerRegistration<TaskReportInput, TaskReportDto> = {
    query: RunTaskReport,
    access: REPORT,
    validate: readInput,
    handle: run,
  }
  const reportExport: QueryHandlerRegistration<TaskReportInput, TaskReportDto> = {
    query: ExportTaskReport,
    access: EXPORT,
    validate: readInput,
    handle: run,
  }
  return [all, report, reportExport]
}
