/**
 * Elden çıkarmalar: dışa aktarma ve raporlar (üreten: atlas make:entity).
 * Hesaplanan ölçüler (kâr, yaş gibi) RULES içindeki `totals` işlevlerine elle eklenir.
 */
import { __ } from '@atlas/kernel'
import { InputReader, reportCuts, summarize, type QueryHandlerRegistration, type ReportValue, type ScopedTable, type TableWhere } from '@atlas/sdk'
import {
  ExportDisposals,
  ExportDisposalReport,
  RunDisposalReport,
  type DisposalDto,
  type DisposalReportDto,
  type DisposalReportId,
  type DisposalReportInput,
} from '../contracts/index.ts'
import { toDisposal, type DisposalRow } from './disposal.ts'

const EXPORT = { permission: 'assets.disposal.export' } as const
const REPORT = { permission: 'assets.disposal.report' } as const
const DATE = /^\d{4}-\d{2}-\d{2}$/

interface Rule {
  /** Dönemin baktığı gün: YYYY-AA-GG ya da '' */
  readonly date: (d: DisposalDto) => string
  readonly filters: Readonly<Record<string, (value: string) => TableWhere<DisposalRow>>>
  readonly groups: Readonly<Record<string, (d: DisposalDto) => string>>
  readonly totals: Readonly<Record<string, (d: DisposalDto) => ReportValue>>
  /** Rapora giren durumlar; verilmezse hepsi */
  readonly states?: readonly string[]
}
const RULES: Readonly<Record<DisposalReportId, Rule>> = {
  'summary': {
    date: (d) => d.disposedOn ?? '',
    filters: {
      status: (v) => ({ status: v }),
      assetId: (v) => ({ asset_id: v }),
      kind: (v) => ({ kind: v }),
    },
    groups: {
      kind: (d) => d.kind,
      month: (d) => (d.disposedOn ?? '').slice(0, 7),
    },
    totals: {
      saleAmount: (d) => d.saleAmount,
      cost: (d) => d.cost,
      accumulated: (d) => d.accumulated,
    },
    states: ['done'],
  },
}

function readInput(input: unknown): DisposalReportInput {
  const r = new InputReader(input)
  const report = (r.text('report', { required: true, pattern: /^(summary)$/ }) ?? '') as DisposalReportId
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

export function disposalReportQueryHandlers(table: ScopedTable<DisposalRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, DisposalDto[]> = {
    query: ExportDisposals,
    access: EXPORT,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toDisposal)
    },
  }
  async function run(input: DisposalReportInput): Promise<DisposalReportDto> {
    const rule = RULES[input.report]
    const where: TableWhere<DisposalRow> = {}
    for (const [name, value] of Object.entries(input.filters ?? {})) Object.assign(where, rule.filters[name]!(value))
    const found = (await table.find(where, { orderBy: [['created_at', 'desc']] })).map(toDisposal).filter((d) => !rule.states || rule.states.includes(d.status))
    const { from = '', to = '9999-12-31' } = input
    const records = input.from || input.to ? found.filter((d) => rule.date(d) && rule.date(d) >= from && rule.date(d) <= to) : found
    const { groups, total } = summarize(records, { group: input.group ? rule.groups[input.group] : undefined, totals: rule.totals })
    return { groups, ...reportCuts(records, rule, input), records: input.group ? [] : records, total }
  }
  const report: QueryHandlerRegistration<DisposalReportInput, DisposalReportDto> = {
    query: RunDisposalReport,
    access: REPORT,
    validate: readInput,
    handle: run,
  }
  const reportExport: QueryHandlerRegistration<DisposalReportInput, DisposalReportDto> = {
    query: ExportDisposalReport,
    access: EXPORT,
    validate: readInput,
    handle: run,
  }
  return [all, report, reportExport]
}
