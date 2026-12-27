/**
 * Uygunsuzluklar: dışa aktarma ve raporlar (üreten: atlas make:entity).
 * Hesaplanan ölçüler (kâr, yaş gibi) RULES içindeki `totals` işlevlerine elle eklenir.
 */
import { __ } from '@atlas/kernel'
import { InputReader, localDate, reportCuts, summarize, type QueryHandlerRegistration, type ReportValue, type ScopedTable, type TableWhere } from '@atlas/sdk'
import {
  ExportNcrs,
  ExportNcrReport,
  RunNcrReport,
  type NcrDto,
  type NcrReportDto,
  type NcrReportId,
  type NcrReportInput,
} from '../contracts/index.ts'
import { toNcr } from './ncr.ts'
import type { NcrRow } from './rows.ts'

const EXPORT = { permission: 'quality.ncr.export' } as const
const REPORT = { permission: 'quality.ncr.report' } as const
const DATE = /^\d{4}-\d{2}-\d{2}$/

interface Rule {
  /** Dönemin baktığı gün: YYYY-AA-GG ya da '' */
  readonly date: (d: NcrDto) => string
  readonly filters: Readonly<Record<string, (value: string) => TableWhere<NcrRow>>>
  readonly groups: Readonly<Record<string, (d: NcrDto) => string>>
  readonly totals: Readonly<Record<string, (d: NcrDto) => ReportValue>>
}
const RULES: Readonly<Record<NcrReportId, Rule>> = {
  'summary': {
    date: (d) => localDate(new Date(d.createdAt)),
    filters: {
      typeId: (v) => ({ type_id: v }),
      sourceType: (v) => ({ source_type: v }),
      severity: (v) => ({ severity: v }),
      supplierId: (v) => ({ supplier_id: v }),
      variantId: (v) => ({ variant_id: v }),
      disposition: (v) => ({ disposition: v }),
      status: (v) => ({ status: v }),
    },
    groups: {
      typeId: (d) => d.typeId ?? '',
      supplierId: (d) => d.supplierId ?? '',
      variantId: (d) => d.variantId ?? '',
      sourceType: (d) => d.sourceType,
      severity: (d) => d.severity,
      disposition: (d) => d.disposition ?? '',
      status: (d) => d.status,
      month: (d) => localDate(new Date(d.createdAt)).slice(0, 7),
    },
    totals: {
      qty: (d) => d.qty,
      cost: (d) => d.cost,
    },
  },
}

function readInput(input: unknown): NcrReportInput {
  const r = new InputReader(input)
  const report = (r.text('report', { required: true, pattern: /^(summary)$/ }) ?? '') as NcrReportId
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

export function ncrReportQueryHandlers(table: ScopedTable<NcrRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, NcrDto[]> = {
    query: ExportNcrs,
    access: EXPORT,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toNcr)
    },
  }
  async function run(input: NcrReportInput): Promise<NcrReportDto> {
    const rule = RULES[input.report]
    const where: TableWhere<NcrRow> = {}
    for (const [name, value] of Object.entries(input.filters ?? {})) Object.assign(where, rule.filters[name]!(value))
    const found = (await table.find(where, { orderBy: [['created_at', 'desc']] })).map(toNcr)
    const { from = '', to = '9999-12-31' } = input
    const records = input.from || input.to ? found.filter((d) => rule.date(d) && rule.date(d) >= from && rule.date(d) <= to) : found
    const { groups, total } = summarize(records, { group: input.group ? rule.groups[input.group] : undefined, totals: rule.totals })
    return { groups, ...reportCuts(records, rule, input), records: input.group ? [] : records, total }
  }
  const report: QueryHandlerRegistration<NcrReportInput, NcrReportDto> = {
    query: RunNcrReport,
    access: REPORT,
    validate: readInput,
    handle: run,
  }
  const reportExport: QueryHandlerRegistration<NcrReportInput, NcrReportDto> = {
    query: ExportNcrReport,
    access: EXPORT,
    validate: readInput,
    handle: run,
  }
  return [all, report, reportExport]
}
