/**
 * Zimmetler: dışa aktarma ve raporlar (üreten: atlas make:entity).
 * Hesaplanan ölçüler (kâr, yaş gibi) RULES içindeki `totals` işlevlerine elle eklenir.
 */
import { __ } from '@atlas/kernel'
import { InputReader, reportCuts, summarize, type QueryHandlerRegistration, type ReportValue, type ScopedTable, type TableWhere } from '@atlas/sdk'
import {
  ExportAssetIssues,
  ExportAssetIssueReport,
  RunAssetIssueReport,
  type AssetIssueDto,
  type AssetIssueReportDto,
  type AssetIssueReportId,
  type AssetIssueReportInput,
} from '../contracts/index.ts'
import { toAssetIssue, visibleAssetIssue, type AssetIssueRow } from './asset-issue.ts'
import type { PeopleTables } from './rows.ts'

const EXPORT = { permission: 'hr.asset-issue.export' } as const
const REPORT = { permission: 'hr.asset-issue.report' } as const
const DATE = /^\d{4}-\d{2}-\d{2}$/

interface Rule {
  /** Dönemin baktığı gün: YYYY-AA-GG ya da '' */
  readonly date: (d: AssetIssueDto) => string
  readonly filters: Readonly<Record<string, (value: string) => TableWhere<AssetIssueRow>>>
  readonly groups: Readonly<Record<string, (d: AssetIssueDto) => string>>
  readonly totals: Readonly<Record<string, (d: AssetIssueDto) => ReportValue>>
}
const RULES: Readonly<Record<AssetIssueReportId, Rule>> = {
  'summary': {
    date: (d) => d.issuedOn ?? '',
    filters: {
      status: (v) => ({ status: v }),
      employeeId: (v) => ({ employee_id: v }),
      category: (v) => ({ category: v }),
    },
    groups: {
      employeeId: (d) => d.employeeId,
      category: (d) => d.category,
      status: (d) => d.status,
    },
    totals: {},
  },
}

function readInput(input: unknown): AssetIssueReportInput {
  const r = new InputReader(input)
  const report = (r.text('report', { required: true, pattern: /^(summary)$/ }) ?? '') as AssetIssueReportId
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

export function assetIssueReportQueryHandlers(people: PeopleTables, table: ScopedTable<AssetIssueRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, AssetIssueDto[]> = {
    query: ExportAssetIssues,
    access: EXPORT,
    async handle(_input, ctx) {
      return ((await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleAssetIssue(ctx, people))).map(toAssetIssue)
    },
  }
  async function run(input: AssetIssueReportInput, ctx: Parameters<typeof visibleAssetIssue>[0]): Promise<AssetIssueReportDto> {
    const rule = RULES[input.report]
    const where: TableWhere<AssetIssueRow> = {}
    for (const [name, value] of Object.entries(input.filters ?? {})) Object.assign(where, rule.filters[name]!(value))
    const found = ((await table.find(where, { orderBy: [['created_at', 'desc']] })).filter(await visibleAssetIssue(ctx, people))).map(toAssetIssue)
    const { from = '', to = '9999-12-31' } = input
    const records = input.from || input.to ? found.filter((d) => rule.date(d) && rule.date(d) >= from && rule.date(d) <= to) : found
    const { groups, total } = summarize(records, { group: input.group ? rule.groups[input.group] : undefined, totals: rule.totals })
    return { groups, ...reportCuts(records, rule, input), records: input.group ? [] : records, total }
  }
  const report: QueryHandlerRegistration<AssetIssueReportInput, AssetIssueReportDto> = {
    query: RunAssetIssueReport,
    access: REPORT,
    validate: readInput,
    handle: run,
  }
  const reportExport: QueryHandlerRegistration<AssetIssueReportInput, AssetIssueReportDto> = {
    query: ExportAssetIssueReport,
    access: EXPORT,
    validate: readInput,
    handle: run,
  }
  return [all, report, reportExport]
}
