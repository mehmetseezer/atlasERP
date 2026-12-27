/**
 * Arıza bildirimleri: dışa aktarma ve raporlar (üreten: atlas make:entity).
 * Hesaplanan ölçüler (kâr, yaş gibi) RULES içindeki `totals` işlevlerine elle eklenir.
 */
import { __ } from '@atlas/kernel'
import { InputReader, localDate, reportCuts, summarize, type QueryHandlerRegistration, type ReportValue, type TableWhere } from '@atlas/sdk'
import {
  ExportRequests,
  ExportRequestReport,
  RunRequestReport,
  type RequestDto,
  type RequestReportDto,
  type RequestReportId,
  type RequestReportInput,
} from '../contracts/index.ts'
import { visibleRequest } from './access.ts'
import type { MaintenanceTables } from './tables.ts'
import { toRequest, type RequestRow } from './request.ts'

const EXPORT = { permission: 'maintenance.request.export' } as const
const REPORT = { permission: 'maintenance.request.report' } as const
const DATE = /^\d{4}-\d{2}-\d{2}$/

interface Rule {
  /** Dönemin baktığı gün: YYYY-AA-GG ya da '' */
  readonly date: (d: RequestDto) => string
  readonly filters: Readonly<Record<string, (value: string) => TableWhere<RequestRow>>>
  readonly groups: Readonly<Record<string, (d: RequestDto) => string>>
  readonly totals: Readonly<Record<string, (d: RequestDto) => ReportValue>>
}
const RULES: Readonly<Record<RequestReportId, Rule>> = {
  'summary': {
    date: (d) => localDate(new Date(d.createdAt)),
    filters: {
      equipmentId: (v) => ({ equipment_id: v }),
      failureCodeId: (v) => ({ failure_code_id: v }),
      priority: (v) => ({ priority: v }),
      status: (v) => ({ status: v }),
    },
    groups: {
      failureCodeId: (d) => d.failureCodeId ?? '',
      equipmentId: (d) => d.equipmentId,
      priority: (d) => d.priority,
      status: (d) => d.status,
      month: (d) => localDate(new Date(d.createdAt)).slice(0, 7),
    },
    totals: {},
  },
}

function readInput(input: unknown): RequestReportInput {
  const r = new InputReader(input)
  const report = (r.text('report', { required: true, pattern: /^(summary)$/ }) ?? '') as RequestReportId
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

export function requestReportQueryHandlers(t: MaintenanceTables) {
  const table = t.requests
  const all: QueryHandlerRegistration<Record<string, never>, RequestDto[]> = {
    query: ExportRequests,
    access: EXPORT,
    async handle(_input, ctx) {
      return ((await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleRequest(ctx, t))).map(toRequest)
    },
  }
  async function run(input: RequestReportInput, ctx: Parameters<typeof visibleRequest>[0]): Promise<RequestReportDto> {
    const rule = RULES[input.report]
    const where: TableWhere<RequestRow> = {}
    for (const [name, value] of Object.entries(input.filters ?? {})) Object.assign(where, rule.filters[name]!(value))
    const found = ((await table.find(where, { orderBy: [['created_at', 'desc']] })).filter(await visibleRequest(ctx, t))).map(toRequest)
    const { from = '', to = '9999-12-31' } = input
    const records = input.from || input.to ? found.filter((d) => rule.date(d) && rule.date(d) >= from && rule.date(d) <= to) : found
    const { groups, total } = summarize(records, { group: input.group ? rule.groups[input.group] : undefined, totals: rule.totals })
    return { groups, ...reportCuts(records, rule, input), records: input.group ? [] : records, total }
  }
  const report: QueryHandlerRegistration<RequestReportInput, RequestReportDto> = {
    query: RunRequestReport,
    access: REPORT,
    validate: readInput,
    handle: run,
  }
  const reportExport: QueryHandlerRegistration<RequestReportInput, RequestReportDto> = {
    query: ExportRequestReport,
    access: EXPORT,
    validate: readInput,
    handle: run,
  }
  return [all, report, reportExport]
}
