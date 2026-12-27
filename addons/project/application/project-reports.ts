/**
 * Projeler: dışa aktarma ve raporlar (üreten: atlas make:entity).
 * Hesaplanan ölçüler (kâr, yaş gibi) RULES içindeki `totals` işlevlerine elle eklenir.
 */
import { __ } from '@atlas/kernel'
import { InputReader, reportCuts, summarize, type QueryHandlerRegistration, type ReportValue, type ScopedTable, type TableWhere } from '@atlas/sdk'
import {
  ExportProjects,
  ExportProjectReport,
  RunProjectReport,
  type ProjectDto,
  type ProjectReportDto,
  type ProjectReportId,
  type ProjectReportInput,
} from '../contracts/index.ts'
import { toProject } from './project.ts'
import { visibleProject } from './access.ts'
import type { AccessTables, ProjectRow } from './rows.ts'

const EXPORT = { permission: 'project.project.export' } as const
const REPORT = { permission: 'project.project.report' } as const
const DATE = /^\d{4}-\d{2}-\d{2}$/

interface Rule {
  /** Dönemin baktığı gün: YYYY-AA-GG ya da '' */
  readonly date: (d: ProjectDto) => string
  readonly filters: Readonly<Record<string, (value: string) => TableWhere<ProjectRow>>>
  readonly groups: Readonly<Record<string, (d: ProjectDto) => string>>
  readonly totals: Readonly<Record<string, (d: ProjectDto) => ReportValue>>
}
const RULES: Readonly<Record<ProjectReportId, Rule>> = {
  'summary': {
    date: (d) => d.startDate ?? '',
    filters: {
      status: (v) => ({ status: v }),
      partnerId: (v) => ({ partner_id: v }),
      billingType: (v) => ({ billing_type: v }),
      managerUserId: (v) => ({ manager_user_id: v }),
    },
    groups: {
      partnerId: (d) => d.partnerId ?? '',
      managerUserId: (d) => d.managerUserId,
      billingType: (d) => d.billingType,
      status: (d) => d.status,
      month: (d) => (d.startDate ?? '').slice(0, 7),
    },
    totals: {
      budgetHours: (d) => d.budgetHours,
    },
  },
}

function readInput(input: unknown): ProjectReportInput {
  const r = new InputReader(input)
  const report = (r.text('report', { required: true, pattern: /^(summary)$/ }) ?? '') as ProjectReportId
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

export function projectReportQueryHandlers(t: AccessTables & { readonly projects: ScopedTable<ProjectRow> }) {
  const table = t.projects
  const all: QueryHandlerRegistration<Record<string, never>, ProjectDto[]> = {
    query: ExportProjects,
    access: EXPORT,
    async handle(_input, ctx) {
      return ((await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleProject(ctx, t))).map(toProject)
    },
  }
  async function run(input: ProjectReportInput, ctx: Parameters<typeof visibleProject>[0]): Promise<ProjectReportDto> {
    const rule = RULES[input.report]
    const where: TableWhere<ProjectRow> = {}
    for (const [name, value] of Object.entries(input.filters ?? {})) Object.assign(where, rule.filters[name]!(value))
    const found = ((await table.find(where, { orderBy: [['created_at', 'desc']] })).filter(await visibleProject(ctx, t))).map(toProject)
    const { from = '', to = '9999-12-31' } = input
    const records = input.from || input.to ? found.filter((d) => rule.date(d) && rule.date(d) >= from && rule.date(d) <= to) : found
    const { groups, total } = summarize(records, { group: input.group ? rule.groups[input.group] : undefined, totals: rule.totals })
    return { groups, ...reportCuts(records, rule, input), records: input.group ? [] : records, total }
  }
  const report: QueryHandlerRegistration<ProjectReportInput, ProjectReportDto> = {
    query: RunProjectReport,
    access: REPORT,
    validate: readInput,
    handle: run,
  }
  const reportExport: QueryHandlerRegistration<ProjectReportInput, ProjectReportDto> = {
    query: ExportProjectReport,
    access: EXPORT,
    validate: readInput,
    handle: run,
  }
  return [all, report, reportExport]
}
