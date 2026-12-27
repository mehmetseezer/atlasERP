/**
 * Fırsatlar: dışa aktarma ve raporlar (üreten: atlas make:entity).
 * Hesaplanan ölçüler (kâr, yaş gibi) RULES içindeki `totals` işlevlerine elle eklenir.
 */
import { __ } from '@atlas/kernel'
import { InputReader, reportCuts, summarize, type QueryHandlerRegistration, type ReportValue, type ScopedTable, type TableWhere } from '@atlas/sdk'
import {
  ExportOpportunities,
  ExportOpportunityReport,
  RunOpportunityReport,
  type OpportunityDto,
  type OpportunityReportDto,
  type OpportunityReportId,
  type OpportunityReportInput,
} from '../contracts/index.ts'
import { toOpportunity, visibleOpportunity, type OpportunityRow } from './opportunity.ts'
import { withOpportunityTotals, type OpportunityLineRow } from './opportunity-line.ts'
import type { TeamDirectory } from './team-directory.ts'

const EXPORT = { permission: 'crm.opportunity.export' } as const
const REPORT = { permission: 'crm.opportunity.report' } as const
const DATE = /^\d{4}-\d{2}-\d{2}$/

interface Rule {
  /** Dönemin baktığı gün: YYYY-AA-GG ya da '' */
  readonly date: (d: OpportunityDto) => string
  readonly filters: Readonly<Record<string, (value: string) => TableWhere<OpportunityRow>>>
  readonly groups: Readonly<Record<string, (d: OpportunityDto) => string>>
  readonly totals: Readonly<Record<string, (d: OpportunityDto) => ReportValue>>
  /** Rapora giren durumlar; verilmezse hepsi */
  readonly states?: readonly string[]
}
const RULES: Readonly<Record<OpportunityReportId, Rule>> = {
  'pipeline': {
    date: (d) => d.expectedClose ?? '',
    filters: {
      status: (v) => ({ status: v }),
      partnerId: (v) => ({ partner_id: v }),
      stageId: (v) => ({ stage_id: v }),
      ownerId: (v) => ({ owner_id: v }),
      campaignId: (v) => ({ campaign_id: v }),
      quotationId: (v) => ({ quotation_id: v }),
      lostReasonId: (v) => ({ lost_reason_id: v }),
    },
    groups: {
      stageId: (d) => d.stageId,
      ownerId: (d) => d.ownerId ?? '',
      month: (d) => (d.expectedClose ?? '').slice(0, 7),
    },
    totals: {
      expectedRevenue: (d) => d.expectedRevenue,
      weightedRevenue: (d) => d.weightedRevenue,
    },
    states: ['open', 'quoted'],
  },
  'lost': {
    date: (d) => d.expectedClose ?? '',
    filters: {
      status: (v) => ({ status: v }),
      lostReasonId: (v) => ({ lost_reason_id: v }),
      ownerId: (v) => ({ owner_id: v }),
    },
    groups: {
      lostReasonId: (d) => d.lostReasonId ?? '',
      campaignId: (d) => d.campaignId ?? '',
    },
    totals: {
      expectedRevenue: (d) => d.expectedRevenue,
    },
    states: ['lost'],
  },
}

function readInput(input: unknown): OpportunityReportInput {
  const r = new InputReader(input)
  const report = (r.text('report', { required: true, pattern: /^(pipeline|lost)$/ }) ?? '') as OpportunityReportId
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

export function opportunityReportQueryHandlers(teams: TeamDirectory, table: ScopedTable<OpportunityRow>, lines: ScopedTable<OpportunityLineRow>) {
  const all: QueryHandlerRegistration<Record<string, never>, OpportunityDto[]> = {
    query: ExportOpportunities,
    access: EXPORT,
    async handle(_input, ctx) {
      return (await withOpportunityTotals(lines, (await table.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleOpportunity(ctx, teams)))).map(toOpportunity)
    },
  }
  async function run(input: OpportunityReportInput, ctx: Parameters<typeof visibleOpportunity>[0]): Promise<OpportunityReportDto> {
    const rule = RULES[input.report]
    const where: TableWhere<OpportunityRow> = {}
    for (const [name, value] of Object.entries(input.filters ?? {})) Object.assign(where, rule.filters[name]!(value))
    const found = (await withOpportunityTotals(lines, (await table.find(where, { orderBy: [['created_at', 'desc']] })).filter(await visibleOpportunity(ctx, teams)))).map(toOpportunity).filter((d) => !rule.states || rule.states.includes(d.status))
    const { from = '', to = '9999-12-31' } = input
    const records = input.from || input.to ? found.filter((d) => rule.date(d) && rule.date(d) >= from && rule.date(d) <= to) : found
    const { groups, total } = summarize(records, { group: input.group ? rule.groups[input.group] : undefined, totals: rule.totals })
    return { groups, ...reportCuts(records, rule, input), records: input.group ? [] : records, total }
  }
  const report: QueryHandlerRegistration<OpportunityReportInput, OpportunityReportDto> = {
    query: RunOpportunityReport,
    access: REPORT,
    validate: readInput,
    handle: run,
  }
  const reportExport: QueryHandlerRegistration<OpportunityReportInput, OpportunityReportDto> = {
    query: ExportOpportunityReport,
    access: EXPORT,
    validate: readInput,
    handle: run,
  }
  return [all, report, reportExport]
}
