/**
 * Biletler: dışa aktarma ve raporlar (üreten: atlas make:entity).
 * Hesaplanan ölçüler (kâr, yaş gibi) RULES içindeki `totals` işlevlerine elle eklenir.
 */
import { __ } from '@atlas/kernel'
import { InputReader, localDate, reportCuts, summarize, type QueryHandlerRegistration, type ReportValue, type TableWhere } from '@atlas/sdk'
import {
  ExportTickets,
  ExportTicketReport,
  RunTicketReport,
  type TicketDto,
  type TicketReportDto,
  type TicketReportId,
  type TicketReportInput,
} from '../contracts/index.ts'
import { visibleTicket } from './access.ts'
import type { HelpdeskTables } from './tables.ts'
import { toTicket, type TicketRow } from './ticket.ts'

const EXPORT = { permission: 'helpdesk.ticket.export' } as const
const REPORT = { permission: 'helpdesk.ticket.report' } as const
const DATE = /^\d{4}-\d{2}-\d{2}$/

interface Rule {
  /** Dönemin baktığı gün: YYYY-AA-GG ya da '' */
  readonly date: (d: TicketDto) => string
  readonly filters: Readonly<Record<string, (value: string) => TableWhere<TicketRow>>>
  readonly groups: Readonly<Record<string, (d: TicketDto) => string>>
  readonly totals: Readonly<Record<string, (d: TicketDto) => ReportValue>>
}
const RULES: Readonly<Record<TicketReportId, Rule>> = {
  'summary': {
    date: (d) => localDate(new Date(d.createdAt)),
    filters: {
      channel: (v) => ({ channel: v }),
      categoryId: (v) => ({ category_id: v }),
      teamId: (v) => ({ team_id: v }),
      assigneeId: (v) => ({ assignee_id: v }),
      priority: (v) => ({ priority: v }),
      status: (v) => ({ status: v }),
      partnerId: (v) => ({ partner_id: v }),
    },
    groups: {
      channel: (d) => d.channel,
      categoryId: (d) => d.categoryId ?? '',
      teamId: (d) => d.teamId ?? '',
      assigneeId: (d) => d.assigneeId ?? '',
      priority: (d) => d.priority ?? '',
      status: (d) => d.status,
      partnerId: (d) => d.partnerId ?? '',
      month: (d) => localDate(new Date(d.createdAt)).slice(0, 7),
    },
    totals: {},
  },
}

function readInput(input: unknown): TicketReportInput {
  const r = new InputReader(input)
  const report = (r.text('report', { required: true, pattern: /^(summary)$/ }) ?? '') as TicketReportId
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

export function ticketReportQueryHandlers(t: HelpdeskTables) {
  const all: QueryHandlerRegistration<Record<string, never>, TicketDto[]> = {
    query: ExportTickets,
    access: EXPORT,
    async handle(_input, ctx) {
      return ((await t.tickets.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleTicket(ctx, t))).map(toTicket)
    },
  }
  async function run(input: TicketReportInput, ctx: Parameters<typeof visibleTicket>[0]): Promise<TicketReportDto> {
    const rule = RULES[input.report]
    const where: TableWhere<TicketRow> = {}
    for (const [name, value] of Object.entries(input.filters ?? {})) Object.assign(where, rule.filters[name]!(value))
    const found = ((await t.tickets.find(where, { orderBy: [['created_at', 'desc']] })).filter(await visibleTicket(ctx, t))).map(toTicket)
    const { from = '', to = '9999-12-31' } = input
    const records = input.from || input.to ? found.filter((d) => rule.date(d) && rule.date(d) >= from && rule.date(d) <= to) : found
    const { groups, total } = summarize(records, { group: input.group ? rule.groups[input.group] : undefined, totals: rule.totals })
    return { groups, ...reportCuts(records, rule, input), records: input.group ? [] : records, total }
  }
  const report: QueryHandlerRegistration<TicketReportInput, TicketReportDto> = {
    query: RunTicketReport,
    access: REPORT,
    validate: readInput,
    handle: run,
  }
  const reportExport: QueryHandlerRegistration<TicketReportInput, TicketReportDto> = {
    query: ExportTicketReport,
    access: EXPORT,
    validate: readInput,
    handle: run,
  }
  return [all, report, reportExport]
}
