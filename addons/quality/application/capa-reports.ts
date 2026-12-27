/**
 * DÖF kayıtları: dışa aktarma ve raporlar (üreten: atlas make:entity).
 * Hesaplanan ölçüler (kâr, yaş gibi) RULES içindeki `totals` işlevlerine elle eklenir.
 */
import { __ } from '@atlas/kernel'
import { InputReader, localDate, reportCuts, summarize, type QueryHandlerRegistration, type ReportValue, type ScopedTable, type TableWhere } from '@atlas/sdk'
import {
  ExportCapas,
  ExportCapaReport,
  RunCapaReport,
  type CapaDto,
  type CapaReportDto,
  type CapaReportId,
  type CapaReportInput,
} from '../contracts/index.ts'
import { toCapa } from './capa.ts'
import type { CapaRow } from './rows.ts'

const EXPORT = { permission: 'quality.capa.export' } as const
const REPORT = { permission: 'quality.capa.report' } as const
const DATE = /^\d{4}-\d{2}-\d{2}$/

interface Rule {
  /** Dönemin baktığı gün: YYYY-AA-GG ya da '' */
  readonly date: (d: CapaDto) => string
  readonly filters: Readonly<Record<string, (value: string) => TableWhere<CapaRow>>>
  readonly groups: Readonly<Record<string, (d: CapaDto) => string>>
  readonly totals: Readonly<Record<string, (d: CapaDto) => ReportValue>>
}
const RULES: Readonly<Record<CapaReportId, Rule>> = {
  'summary': {
    date: (d) => localDate(new Date(d.createdAt)),
    filters: {
      type: (v) => ({ type: v }),
      ownerId: (v) => ({ owner_id: v }),
      effective: (v) => ({ effective: v }),
      status: (v) => ({ status: v }),
    },
    groups: {
      ownerId: (d) => d.ownerId,
      type: (d) => d.type,
      status: (d) => d.status,
      effective: (d) => d.effective ?? '',
      month: (d) => localDate(new Date(d.createdAt)).slice(0, 7),
    },
    totals: {},
  },
}

function readInput(input: unknown): CapaReportInput {
  const r = new InputReader(input)
  const report = (r.text('report', { required: true, pattern: /^(summary)$/ }) ?? '') as CapaReportId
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

export function capaReportQueryHandlers(table: ScopedTable<CapaRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, CapaDto[]> = {
    query: ExportCapas,
    access: EXPORT,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toCapa)
    },
  }
  async function run(input: CapaReportInput): Promise<CapaReportDto> {
    const rule = RULES[input.report]
    const where: TableWhere<CapaRow> = {}
    for (const [name, value] of Object.entries(input.filters ?? {})) Object.assign(where, rule.filters[name]!(value))
    const found = (await table.find(where, { orderBy: [['created_at', 'desc']] })).map(toCapa)
    const { from = '', to = '9999-12-31' } = input
    const records = input.from || input.to ? found.filter((d) => rule.date(d) && rule.date(d) >= from && rule.date(d) <= to) : found
    const { groups, total } = summarize(records, { group: input.group ? rule.groups[input.group] : undefined, totals: rule.totals })
    return { groups, ...reportCuts(records, rule, input), records: input.group ? [] : records, total }
  }
  const report: QueryHandlerRegistration<CapaReportInput, CapaReportDto> = {
    query: RunCapaReport,
    access: REPORT,
    validate: readInput,
    handle: run,
  }
  const reportExport: QueryHandlerRegistration<CapaReportInput, CapaReportDto> = {
    query: ExportCapaReport,
    access: EXPORT,
    validate: readInput,
    handle: run,
  }
  return [all, report, reportExport]
}
