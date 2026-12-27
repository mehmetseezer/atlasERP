/** Destek · Bileti birleştirme, süre yazma, memnuniyet puanı ve memnuniyet raporu. */
import { __, translated } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { DeleteTicketTime, ListCategories, ListTeams, ListTicketLinkChoices, LogTicketTime, MergeTicket, RecordSurvey, ReportSatisfaction, SetTicketProject, type SatisfactionGroup } from '../../../contracts/index.ts'
import { flag, formFailure, str } from '../form-errors.ts'
import { when } from '../ticket-view.ts'
import { ticketPage } from './ticket.controller.ts'

const page = (ctx: HttpRequestContext, id: string) => `${ctx.url('tickets.show', { id })}?saved=1`

/** Komutu çalıştırır; hata kayıt sayfasında, yazılan değerlerle gösterilir. */
async function run(ctx: HttpRequestContext, fields: readonly string[], work: () => Promise<string>): Promise<HttpResponse> {
  try {
    return respond.redirect(page(ctx, await work()))
  } catch (error) {
    return ticketPage(ctx, { failure: formFailure(error), draft: Object.fromEntries(fields.map((f) => [f, str(ctx.body[f])])) }, 422)
  }
}

export const merge = (ctx: HttpRequestContext) =>
  run(ctx, ['targetId'], async () => (await ctx.commands.dispatch(MergeTicket, { id: ctx.params.id!, version: Number(ctx.body.version), targetId: str(ctx.body.targetId) })).id)

export const project = (ctx: HttpRequestContext) =>
  run(ctx, [], async () => {
    const projectId = str(ctx.body.projectId)
    await ctx.commands.dispatch(SetTicketProject, { id: ctx.params.id!, ...(projectId ? { projectId } : {}) })
    return ctx.params.id!
  })

export const logTime = (ctx: HttpRequestContext) =>
  run(ctx, ['workDate', 'hours', 'timeDescription'], async () => {
    const workDate = str(ctx.body.workDate)
    await ctx.commands.dispatch(LogTicketTime, { id: ctx.params.id!, hours: str(ctx.body.hours).trim(), description: str(ctx.body.timeDescription), billable: flag(ctx.body.billable), ...(workDate ? { workDate } : {}) })
    return ctx.params.id!
  })

export const deleteTime = (ctx: HttpRequestContext) =>
  run(ctx, [], async () => {
    await ctx.commands.dispatch(DeleteTicketTime, { id: ctx.params.id!, entryId: ctx.params.entryId! })
    return ctx.params.id!
  })

export const survey = (ctx: HttpRequestContext) =>
  run(ctx, ['score', 'comment'], async () => {
    await ctx.commands.dispatch(RecordSurvey, { id: ctx.params.id!, score: Number(ctx.body.score), comment: str(ctx.body.comment) })
    return ctx.params.id!
  })

const GROUPS: ReadonlyArray<{ readonly value: SatisfactionGroup; readonly label: string; readonly empty: string }> = translated([
  { value: 'month', label: 'Ay', empty: '' },
  { value: 'assigneeId', label: 'Temsilci', empty: 'Atanmamış' },
  { value: 'teamId', label: 'Ekip', empty: 'Ekipsiz' },
  { value: 'categoryId', label: 'Kategori', empty: 'Kategorisiz' },
])

async function namesOf(ctx: HttpRequestContext, group: SatisfactionGroup): Promise<ReadonlyMap<string, string>> {
  if (group === 'assigneeId' && (await ctx.can('helpdesk.ticket.read'))) return new Map((await ctx.queries.ask(ListTicketLinkChoices, { source: 'baseUser' })).map((x) => [x.value, x.label]))
  if (group === 'teamId' && (await ctx.can('helpdesk.team.read'))) return new Map((await ctx.queries.ask(ListTeams, {})).map((x) => [x.id, x.name]))
  if (group === 'categoryId' && (await ctx.can('helpdesk.category.read'))) return new Map((await ctx.queries.ask(ListCategories, {})).map((x) => [x.id, x.name]))
  return new Map()
}

export async function satisfaction(ctx: HttpRequestContext): Promise<HttpResponse> {
  const day = (v: unknown) => (/^\d{4}-\d{2}-\d{2}$/.test(str(v)) ? str(v) : '')
  const [from, to] = [day(ctx.query.from), day(ctx.query.to)]
  const group = GROUPS.find((g) => g.value === ctx.query.group) ?? GROUPS[0]!
  const [report, names] = await Promise.all([ctx.queries.ask(ReportSatisfaction, { group: group.value, ...(from ? { from } : {}), ...(to ? { to } : {}) }), namesOf(ctx, group.value)])
  const label = (key: string) => (group.value === 'month' ? key.split('-').reverse().join('.') : key ? (names.get(key) ?? __('Listede olmayan kayıt')) : group.empty)
  const { total } = report
  return respond.view('helpdesk::satisfaction', {
    values: { from, to, group: group.value },
    groups: GROUPS.map(({ value, label: text }) => ({ value, label: text })),
    groupLabel: group.label,
    tiles: [
      { title: __('Ortalama puan'), value: total.average ? `${total.average} / 5` : '—', icon: 'ti ti-mood-smile' },
      { title: __('Puan veren'), value: String(total.answered), icon: 'ti ti-message-check' },
      { title: __('Yanıt oranı'), value: total.sent ? `%${Math.round((total.answered * 100) / total.sent)}` : '—', icon: 'ti ti-percentage' },
    ],
    rows: report.rows.map((r) => ({ label: label(r.key), sent: r.sent, answered: r.answered, average: r.average || '—', scores: r.scores })),
    comments: report.comments.map((c) => ({ href: ctx.url('tickets.show', { id: c.id }), number: c.number, subject: c.subject, score: `${c.score} / 5`, tone: c.score <= 2 ? 'danger' : c.score === 3 ? 'warning' : 'success', comment: c.comment, at: when(c.answeredAt) })),
    links: { action: ctx.url('satisfaction.index') },
  })
}
