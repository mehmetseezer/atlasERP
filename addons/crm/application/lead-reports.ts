/**
 * Adaylar: dışa aktarma ve raporlar (üreten: atlas make:entity).
 * Hesaplanan ölçüler (kâr, yaş gibi) RULES içindeki `totals` işlevlerine elle eklenir.
 */
import { __ } from '@atlas/kernel'
import { InputReader, localDate, reportCuts, summarize, type QueryHandlerRegistration, type ReportValue, type ScopedTable, type TableWhere } from '@atlas/sdk'
import {
  ExportLeads,
  ExportLeadReport,
  RunLeadReport,
  type LeadDto,
  type LeadReportDto,
  type LeadReportId,
  type LeadReportInput,
} from '../contracts/index.ts'
import { toLead, visibleLead, type LeadRow } from './lead.ts'
import type { TeamDirectory } from './team-directory.ts'

const EXPORT = { permission: 'crm.lead.export' } as const
const REPORT = { permission: 'crm.lead.report' } as const
const DATE = /^\d{4}-\d{2}-\d{2}$/

interface Rule {
  /** Dönemin baktığı gün: YYYY-AA-GG ya da '' */
  readonly date: (d: LeadDto) => string
  readonly filters: Readonly<Record<string, (value: string) => TableWhere<LeadRow>>>
  readonly groups: Readonly<Record<string, (d: LeadDto) => string>>
  readonly totals: Readonly<Record<string, (d: LeadDto) => ReportValue>>
}
const RULES: Readonly<Record<LeadReportId, Rule>> = {
  'sources': {
    date: (d) => localDate(new Date(d.createdAt)),
    filters: {
      status: (v) => ({ status: v }),
      taxOfficeId: (v) => ({ tax_office_id: v }),
      sourceId: (v) => ({ source_id: v }),
      campaignId: (v) => ({ campaign_id: v }),
      ownerId: (v) => ({ owner_id: v }),
      consentMarketing: (v) => ({ consent_marketing: v === 'true' ? 1 : 0 }),
      partnerId: (v) => ({ partner_id: v }),
      opportunityId: (v) => ({ opportunity_id: v }),
      stageId: (v) => ({ stage_id: v }),
    },
    groups: {
      sourceId: (d) => d.sourceId ?? '',
      campaignId: (d) => d.campaignId ?? '',
      status: (d) => d.status,
      month: (d) => localDate(new Date(d.createdAt)).slice(0, 7),
    },
    totals: {},
  },
}

function readInput(input: unknown): LeadReportInput {
  const r = new InputReader(input)
  const report = (r.text('report', { required: true, pattern: /^(sources)$/ }) ?? '') as LeadReportId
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

export function leadReportQueryHandlers(teams: TeamDirectory, table: ScopedTable<LeadRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, LeadDto[]> = {
    query: ExportLeads,
    access: EXPORT,
    async handle(_input, ctx) {
      return ((await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleLead(ctx, teams))).map(toLead)
    },
  }
  async function run(input: LeadReportInput, ctx: Parameters<typeof visibleLead>[0]): Promise<LeadReportDto> {
    const rule = RULES[input.report]
    const where: TableWhere<LeadRow> = {}
    for (const [name, value] of Object.entries(input.filters ?? {})) Object.assign(where, rule.filters[name]!(value))
    const found = ((await table.find(where, { orderBy: [['created_at', 'desc']] })).filter(await visibleLead(ctx, teams))).map(toLead)
    const { from = '', to = '9999-12-31' } = input
    const records = input.from || input.to ? found.filter((d) => rule.date(d) && rule.date(d) >= from && rule.date(d) <= to) : found
    const { groups, total } = summarize(records, { group: input.group ? rule.groups[input.group] : undefined, totals: rule.totals })
    return { groups, ...reportCuts(records, rule, input), records: input.group ? [] : records, total }
  }
  const report: QueryHandlerRegistration<LeadReportInput, LeadReportDto> = {
    query: RunLeadReport,
    access: REPORT,
    validate: readInput,
    handle: run,
  }
  const reportExport: QueryHandlerRegistration<LeadReportInput, LeadReportDto> = {
    query: ExportLeadReport,
    access: EXPORT,
    validate: readInput,
    handle: run,
  }
  return [all, report, reportExport]
}
