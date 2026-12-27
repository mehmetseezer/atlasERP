/**
 * Aktiviteler: dışa aktarma ve raporlar (üreten: atlas make:entity).
 * Hesaplanan ölçüler (kâr, yaş gibi) RULES içindeki `totals` işlevlerine elle eklenir.
 */
import { __ } from '@atlas/kernel'
import { InputReader, reportCuts, summarize, type QueryHandlerRegistration, type ReportValue, type ScopedTable, type TableWhere } from '@atlas/sdk'
import {
  ExportActivities,
  ExportActivityReport,
  RunActivityReport,
  type ActivityDto,
  type ActivityReportDto,
  type ActivityReportId,
  type ActivityReportInput,
} from '../contracts/index.ts'
import { toActivity, visibleActivity, type ActivityRow } from './activity.ts'
import type { TeamDirectory } from './team-directory.ts'

const EXPORT = { permission: 'crm.activity.export' } as const
const REPORT = { permission: 'crm.activity.report' } as const
const DATE = /^\d{4}-\d{2}-\d{2}$/

interface Rule {
  /** Dönemin baktığı gün: YYYY-AA-GG ya da '' */
  readonly date: (d: ActivityDto) => string
  readonly filters: Readonly<Record<string, (value: string) => TableWhere<ActivityRow>>>
  readonly groups: Readonly<Record<string, (d: ActivityDto) => string>>
  readonly totals: Readonly<Record<string, (d: ActivityDto) => ReportValue>>
}
const RULES: Readonly<Record<ActivityReportId, Rule>> = {
  'summary': {
    date: (d) => d.dueOn ?? '',
    filters: {
      status: (v) => ({ status: v }),
      kind: (v) => ({ kind: v }),
      ownerId: (v) => ({ owner_id: v }),
      opportunityId: (v) => ({ opportunity_id: v }),
      leadId: (v) => ({ lead_id: v }),
    },
    groups: {
      ownerId: (d) => d.ownerId ?? '',
      kind: (d) => d.kind,
      month: (d) => (d.dueOn ?? '').slice(0, 7),
    },
    totals: {
      durationMin: (d) => d.durationMin,
    },
  },
}

function readInput(input: unknown): ActivityReportInput {
  const r = new InputReader(input)
  const report = (r.text('report', { required: true, pattern: /^(summary)$/ }) ?? '') as ActivityReportId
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

export function activityReportQueryHandlers(teams: TeamDirectory, table: ScopedTable<ActivityRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, ActivityDto[]> = {
    query: ExportActivities,
    access: EXPORT,
    async handle(_input, ctx) {
      return ((await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleActivity(ctx, teams))).map(toActivity)
    },
  }
  async function run(input: ActivityReportInput, ctx: Parameters<typeof visibleActivity>[0]): Promise<ActivityReportDto> {
    const rule = RULES[input.report]
    const where: TableWhere<ActivityRow> = {}
    for (const [name, value] of Object.entries(input.filters ?? {})) Object.assign(where, rule.filters[name]!(value))
    const found = ((await table.find(where, { orderBy: [['created_at', 'desc']] })).filter(await visibleActivity(ctx, teams))).map(toActivity)
    const { from = '', to = '9999-12-31' } = input
    const records = input.from || input.to ? found.filter((d) => rule.date(d) && rule.date(d) >= from && rule.date(d) <= to) : found
    const { groups, total } = summarize(records, { group: input.group ? rule.groups[input.group] : undefined, totals: rule.totals })
    return { groups, ...reportCuts(records, rule, input), records: input.group ? [] : records, total }
  }
  const report: QueryHandlerRegistration<ActivityReportInput, ActivityReportDto> = {
    query: RunActivityReport,
    access: REPORT,
    validate: readInput,
    handle: run,
  }
  const reportExport: QueryHandlerRegistration<ActivityReportInput, ActivityReportDto> = {
    query: ExportActivityReport,
    access: EXPORT,
    validate: readInput,
    handle: run,
  }
  return [all, report, reportExport]
}
