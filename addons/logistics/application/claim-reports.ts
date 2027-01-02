/**
 * Hasar ve eksik mal: dışa aktarma ve raporlar (üreten: atlas make:entity).
 * Hesaplanan ölçüler (kâr, yaş gibi) RULES içindeki `totals` işlevlerine elle eklenir.
 */
import { __ } from '@atlas/kernel'
import { InputReader, reportCuts, summarize, type QueryHandlerRegistration, type ReportValue, type ScopedTable, type TableWhere } from '@atlas/sdk'
import {
  ExportClaims,
  ExportClaimReport,
  RunClaimReport,
  type ClaimDto,
  type ClaimReportDto,
  type ClaimReportId,
  type ClaimReportInput,
} from '../contracts/index.ts'
import { toClaim, type ClaimRow } from './claim.ts'

const EXPORT = { permission: 'logistics.claim.export' } as const
const REPORT = { permission: 'logistics.claim.report' } as const
const DATE = /^\d{4}-\d{2}-\d{2}$/

interface Rule {
  /** Dönemin baktığı gün: YYYY-AA-GG ya da '' */
  readonly date: (d: ClaimDto) => string
  readonly filters: Readonly<Record<string, (value: string) => TableWhere<ClaimRow>>>
  readonly groups: Readonly<Record<string, (d: ClaimDto) => string>>
  readonly totals: Readonly<Record<string, (d: ClaimDto) => ReportValue>>
}
const RULES: Readonly<Record<ClaimReportId, Rule>> = {
  'losses': {
    date: (d) => d.foundOn ?? '',
    filters: {
      kind: (v) => ({ kind: v }),
      liable: (v) => ({ liable: v }),
    },
    groups: {
      kind: (d) => d.kind,
      liable: (d) => d.liable,
      month: (d) => (d.foundOn ?? '').slice(0, 7),
    },
    totals: {
      claimAmount: (d) => d.claimAmount,
      agreedAmount: (d) => d.agreedAmount,
      recoverAmount: (d) => d.recoverAmount,
    },
  },
}

function readInput(input: unknown): ClaimReportInput {
  const r = new InputReader(input)
  const report = (r.text('report', { required: true, pattern: /^(losses)$/ }) ?? '') as ClaimReportId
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

export function claimReportQueryHandlers(table: ScopedTable<ClaimRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, ClaimDto[]> = {
    query: ExportClaims,
    access: EXPORT,
    async handle() {
      return (await table.find({}, { orderBy: [['created_at', 'desc']] })).map(toClaim)
    },
  }
  async function run(input: ClaimReportInput): Promise<ClaimReportDto> {
    const rule = RULES[input.report]
    const where: TableWhere<ClaimRow> = {}
    for (const [name, value] of Object.entries(input.filters ?? {})) Object.assign(where, rule.filters[name]!(value))
    const found = (await table.find(where, { orderBy: [['created_at', 'desc']] })).map(toClaim)
    const { from = '', to = '9999-12-31' } = input
    const records = input.from || input.to ? found.filter((d) => rule.date(d) && rule.date(d) >= from && rule.date(d) <= to) : found
    const { groups, total } = summarize(records, { group: input.group ? rule.groups[input.group] : undefined, totals: rule.totals })
    return { groups, ...reportCuts(records, rule, input), records: input.group ? [] : records, total }
  }
  const report: QueryHandlerRegistration<ClaimReportInput, ClaimReportDto> = {
    query: RunClaimReport,
    access: REPORT,
    validate: readInput,
    handle: run,
  }
  const reportExport: QueryHandlerRegistration<ClaimReportInput, ClaimReportDto> = {
    query: ExportClaimReport,
    access: EXPORT,
    validate: readInput,
    handle: run,
  }
  return [all, report, reportExport]
}
