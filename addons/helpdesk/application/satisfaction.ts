/** Memnuniyet raporu: gönderilen anket, yanıt ve ortalama puan. */
import { __, numberLocale } from '@atlas/kernel'
import { InputReader, localDate, type QueryHandlerRegistration } from '@atlas/sdk'
import { ReportSatisfaction, type SatisfactionDto, type SatisfactionGroup, type SatisfactionRow } from '../contracts/index.ts'
import { visibleTicket } from './access.ts'
import type { TicketRow } from './rows.ts'
import type { HelpdeskTables } from './tables.ts'

const DATE = /^\d{4}-\d{2}-\d{2}$/
const COMMENTS = 20
type Input = { group: SatisfactionGroup; from?: string; to?: string }

const dayOf = (r: TicketRow) => localDate(new Date((r.survey_sent_at ?? r.csat_at)!))
const KEYS: Readonly<Record<SatisfactionGroup, (r: TicketRow) => string>> = {
  month: (r) => dayOf(r).slice(0, 7),
  assigneeId: (r) => r.assignee_id ?? '',
  teamId: (r) => r.team_id ?? '',
  categoryId: (r) => r.category_id ?? '',
}

function rowOf(key: string, tickets: readonly TicketRow[]): SatisfactionRow {
  const scores = [1, 2, 3, 4, 5].map((n) => tickets.filter((x) => x.csat_score === n).length)
  const answered = scores.reduce((a, b) => a + b, 0)
  const sum = scores.reduce((a, n, i) => a + n * (i + 1), 0)
  return { key, sent: tickets.length, answered, average: answered ? (Math.round((sum * 10) / answered) / 10).toLocaleString(numberLocale(), { minimumFractionDigits: 1 }) : '', scores }
}

export const satisfactionHandler = (t: HelpdeskTables): QueryHandlerRegistration<Input, SatisfactionDto> => ({
  query: ReportSatisfaction,
  access: { permission: 'helpdesk.ticket.report' },
  validate(input) {
    const r = new InputReader(input)
    const group = (r.text('group', { required: true, pattern: /^(month|assigneeId|teamId|categoryId)$/, patternMessage: __('listeden bir değer seçin') }) ?? 'month') as SatisfactionGroup
    const from = r.text('from', { pattern: DATE }) || undefined
    const to = r.text('to', { pattern: DATE }) || undefined
    r.done()
    return { group, ...(from ? { from } : {}), ...(to ? { to } : {}) }
  },
  async handle({ group, from, to }, ctx) {
    const visible = await visibleTicket(ctx, t)
    const tickets = (await t.tickets.find({})).filter((x) => (x.survey_sent_at || x.csat_at) && visible(x) && (!from || dayOf(x) >= from) && (!to || dayOf(x) <= to))
    const groups = new Map<string, TicketRow[]>()
    for (const x of tickets) groups.set(KEYS[group](x), [...(groups.get(KEYS[group](x)) ?? []), x])
    return {
      rows: [...groups].sort(([a], [b]) => (a < b ? 1 : -1)).map(([key, list]) => rowOf(key, list)),
      total: rowOf('', tickets),
      comments: tickets
        .filter((x) => x.csat_score !== null && x.csat_comment)
        .sort((a, b) => (a.csat_at! < b.csat_at! ? 1 : -1))
        .slice(0, COMMENTS)
        .map((x) => ({ id: x.id, number: x.number, subject: x.subject, score: x.csat_score!, comment: x.csat_comment, answeredAt: x.csat_at! })),
    }
  },
})
