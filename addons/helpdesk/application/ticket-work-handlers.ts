/** Bilet birleştirme, harcanan süre, elle yazılan puan ve makale önerisi (Modül Kitapçığı helpdesk, kural 7-9). */
import { NotFoundError, Quantity, ValidationError, __, sourceText } from '@atlas/kernel'
import { ID, InputReader, localDate, type CommandHandlerRegistration, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  DeleteTicketTime,
  GetTicketWork,
  LogTicketTime,
  MergeTicket,
  RecordSurvey,
  SetTicketProject,
  SuggestArticles,
  type ArticleDto,
  type TicketChoice,
  type TicketDto,
  type TicketTimeDto,
  type TicketTimeInput,
  type TicketWorkDto,
} from '../contracts/index.ts'
import { rankArticles } from '../domain/knowledge.ts'
import { visibleTicket } from './access.ts'
import { toArticle } from './article.ts'
import { changeTicket, type HelpdeskDeps } from './flow.ts'
import { addMessage } from './outbox.ts'
import type { TicketRow, TimeRow } from './rows.ts'
import type { HelpdeskTables } from './tables.ts'
import { toTicket } from './ticket-row.ts'
import { keepAnswer } from './ticket-work.ts'

const READ = { permission: 'helpdesk.ticket.read' } as const
const LOG = { permission: 'helpdesk.ticket.log-time' } as const
const RESOURCE = 'helpdesk.ticket'
const FINISHED = ['closed', 'cancelled']
const HOURS = /^\d{1,2}([.,]\d{1,2})?$/
const DATE = /^\d{4}-\d{2}-\d{2}$/
const SUGGESTIONS = 5

const hours = (text: string) => Quantity.parse(text.replace(',', '.'), 'HUR', 4)
const hoursText = (q: Quantity) => q.toDecimalString().replace(/\.?0+$/, '') || '0'
const isDay = (v: string) => !Number.isNaN(Date.parse(v)) && new Date(Date.parse(v)).toISOString().slice(0, 10) === v
const invalid = (path: string, message: string) => new ValidationError(__('Geçersiz girdi'), [{ path, message }])
const choice = (r: TicketRow): TicketChoice => ({ id: r.id, number: r.number, subject: r.subject })
const toTime = (r: TimeRow): TicketTimeDto => ({
  id: r.id,
  userId: r.user_id,
  workDate: r.work_date,
  hours: r.hours,
  description: r.description,
  billable: r.billable === 1,
  projectId: r.project_id,
  projectEntryId: r.project_entry_id,
})

/** Birleştirme başka müşterinin yazışmasını açmamalı: aynı cari ya da aynı e-posta gerekir. */
const sameCustomer = (a: TicketRow, b: TicketRow) => (!!a.partner_id && a.partner_id === b.partner_id) || (!!a.requester_email && a.requester_email === b.requester_email)

const ticketId = (input: unknown) => {
  const r = new InputReader(input)
  const id = r.text('ticketId', { required: true, pattern: ID }) ?? ''
  r.done()
  return { ticketId: id }
}

export function ticketWorkQueryHandlers({ t, s }: HelpdeskDeps) {
  const work: QueryHandlerRegistration<{ ticketId: string }, TicketWorkDto> = {
    query: GetTicketWork,
    access: READ,
    validate: ticketId,
    async handle(input, ctx) {
      const ticket = await t.tickets.findOne({ id: input.ticketId })
      const visible = await visibleTicket(ctx, t)
      if (!ticket || !visible(ticket)) throw new NotFoundError(__('Bilet bulunamadı.'))
      const [target, merged, sameMail, samePartner, entries, projects] = await Promise.all([
        ticket.merged_into_id ? t.tickets.findOne({ id: ticket.merged_into_id }) : undefined,
        t.tickets.find({ merged_into_id: ticket.id }, { orderBy: [['number', 'asc']] }),
        ticket.requester_email ? t.tickets.find({ requester_email: ticket.requester_email }) : [],
        ticket.partner_id ? t.tickets.find({ partner_id: ticket.partner_id }) : [],
        t.timeEntries.find({ ticket_id: ticket.id }, { orderBy: [['work_date', 'desc'], ['created_at', 'desc']] }),
        s.projects.ready() ? s.projects.open() : [],
      ])
      const others = new Map([...sameMail, ...samePartner].map((x) => [x.id, x]))
      return {
        mergedInto: target ? choice(target) : null,
        merged: merged.map(choice),
        mergeTargets: FINISHED.includes(ticket.status)
          ? []
          : [...others.values()].filter((x) => x.id !== ticket.id && !FINISHED.includes(x.status) && visible(x)).sort((a, b) => (a.created_at < b.created_at ? 1 : -1)).map(choice),
        projectsReady: s.projects.ready(),
        projectId: ticket.project_id,
        projects: [...projects].sort((a, b) => Number(b.partnerId === ticket.partner_id) - Number(a.partnerId === ticket.partner_id)).map(({ id, label }) => ({ id, label })),
        entries: entries.map(toTime),
        totalHours: hoursText(entries.reduce((sum, e) => sum.add(hours(e.hours)), hours('0'))),
        surveySentAt: ticket.survey_sent_at,
        score: ticket.csat_score,
        comment: ticket.csat_comment,
        answeredAt: ticket.csat_at,
      }
    },
  }
  return [work]
}

export const articleSuggestHandler = (t: HelpdeskTables): QueryHandlerRegistration<{ ticketId: string }, ArticleDto[]> => ({
  query: SuggestArticles,
  access: { permission: 'helpdesk.article.read' },
  validate: ticketId,
  async handle(input, ctx) {
    const ticket = await t.tickets.findOne({ id: input.ticketId })
    if (!ticket || !(await visibleTicket(ctx, t))(ticket)) throw new NotFoundError(__('Bilet bulunamadı.'))
    // E-postadan açılan bilette açıklama boştur; sorun ilk iletidedir.
    const first = (await t.messages.find({ ticket_id: ticket.id, author_type: 'customer' }, { orderBy: [['created_at', 'asc']], limit: 1 }))[0]
    const articles = (await t.articles.find({ status: 'published' })).map(toArticle)
    return rankArticles(articles, { text: [ticket.subject, ticket.description, first?.body.slice(0, 2000) ?? ''].join(' '), categoryId: ticket.category_id }, SUGGESTIONS)
  },
})

export function ticketWorkCommandHandlers(d: HelpdeskDeps) {
  const { t, s } = d
  async function locked(ctx: HandlerContext, id: string): Promise<TicketRow> {
    const ticket = await t.tickets.lockForUpdate({ id })
    if (!ticket || !(await visibleTicket(ctx, t))(ticket)) throw new NotFoundError(__('Bilet bulunamadı.'))
    return ticket
  }

  const merge: CommandHandlerRegistration<{ id: string; version: number; targetId: string }, TicketDto> = {
    command: MergeTicket,
    access: { permission: 'helpdesk.ticket.merge' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const targetId = r.text('targetId', { required: true, pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) ?? ''
      r.done()
      return { id, version, targetId }
    },
    async handle(input, ctx) {
      if (input.id === input.targetId) throw invalid('targetId', __('bilet kendisiyle birleştirilemez'))
      const source = await locked(ctx, input.id)
      const target = await t.tickets.lockForUpdate({ id: input.targetId })
      if (!target || !(await visibleTicket(ctx, t))(target)) throw invalid('targetId', __('kayıt bulunamadı'))
      if (FINISHED.includes(source.status)) throw new ValidationError(__('Kapanmış ya da iptal edilmiş bilet birleştirilmez.'), [])
      if (FINISHED.includes(target.status)) throw invalid('targetId', __('asıl bilet açık olmalı'))
      if (!sameCustomer(source, target)) throw invalid('targetId', __('yalnızca aynı müşterinin biletleri birleştirilir'))
      // Kuyruktaki ileti taşınırsa asıl biletin talep edenine gider.
      if (source.requester_email !== target.requester_email && (await t.messages.count({ ticket_id: source.id, delivery: 'queued' })))
        throw new ValidationError(__('Bu biletin gönderilmekte olan bir yanıtı var; gönderildikten sonra birleştirin.'), [])

      const by = { author_type: 'system', is_internal: 1 }
      await t.messages.update({ ticket_id: source.id }, { ticket_id: target.id })
      await t.timeEntries.update({ ticket_id: source.id }, { ticket_id: target.id })
      await addMessage(t, ctx, target, { ...by, body: [sourceText('{number} bu biletle birleştirildi: {subject}', { number: source.number, subject: source.subject }), source.description].filter(Boolean).join('\n\n') })
      await addMessage(t, ctx, source, { ...by, body: sourceText('Bu bilet {number} ile birleştirildi; yazışma ve süreler orada.', { number: target.number }) })
      // Süren bir sorun birleşince bekleyen ya da çözülmüş asıl bilet yeniden açılır.
      const running = source.status === 'new' || source.status === 'open'
      const after = running && ['pending_customer', 'resolved'].includes(target.status) ? await changeTicket(d, ctx, target, { status: target.assignee_id ? 'open' : 'new' }, 'merge') : target
      await changeTicket(d, ctx, source, { status: 'cancelled', merged_into_id: target.id }, 'merge', { version: input.version })
      return toTicket(after)
    },
  }

  const setProject: CommandHandlerRegistration<{ id: string; projectId?: string }, void> = {
    command: SetTicketProject,
    access: LOG,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const projectId = r.text('projectId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
      r.done()
      return { id, ...(projectId ? { projectId } : {}) }
    },
    async handle({ id, projectId }, ctx) {
      const ticket = await locked(ctx, id)
      if (projectId && projectId !== ticket.project_id) {
        if (!s.projects.ready()) throw invalid('projectId', __('proje modülü kurulu değil'))
        if (!(await s.projects.open()).some((p) => p.id === projectId)) throw invalid('projectId', __('açık bir proje seçin'))
      }
      await t.tickets.update({ id }, { project_id: projectId ?? null })
      ctx.audit.resource(RESOURCE, id)
    },
  }

  const log: CommandHandlerRegistration<TicketTimeInput, TicketTimeDto> = {
    command: LogTicketTime,
    access: LOG,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const workDate = r.text('workDate', { pattern: DATE, patternMessage: __('geçerli bir tarih girin') }) || undefined
      const spent = r.text('hours', { required: true, pattern: HOURS, patternMessage: __('saat olarak girin, örneğin 1,5') }) ?? ''
      const description = r.text('description', { max: 500 }) ?? ''
      const billable = r.bool('billable') ?? true
      if (workDate && !isDay(workDate)) r.issues.push({ path: 'workDate', message: __('geçerli bir tarih girin') })
      if (HOURS.test(spent) && (hours(spent).isZero() || hours(spent).compare(hours('24')) > 0)) r.issues.push({ path: 'hours', message: __('0 ile 24 saat arasında olmalı') })
      r.done()
      return { id, hours: spent, description, billable, ...(workDate ? { workDate } : {}) }
    },
    async handle(input, ctx) {
      const me = ctx.principal?.kind === 'system' ? undefined : ctx.principal?.userId
      if (!me) throw new ValidationError(__('Süreyi yalnızca oturum açmış kullanıcı yazar.'), [])
      const ticket = await locked(ctx, input.id)
      if (ticket.status === 'cancelled') throw new ValidationError(__('İptal edilmiş bilete süre yazılmaz.'), [])
      const today = localDate(ctx.now())
      const workDate = input.workDate ?? today
      if (workDate > today) throw invalid('workDate', 'ileri tarihli olamaz')
      const row: TimeRow = {
        id: ctx.newId(),
        company_id: ticket.company_id,
        ticket_id: ticket.id,
        user_id: me,
        work_date: workDate,
        hours: hoursText(hours(input.hours)),
        description: input.description ?? '',
        billable: input.billable === false ? 0 : 1,
        project_id: null,
        project_entry_id: null,
        created_at: ctx.now().toISOString(),
      }
      if (ticket.project_id && s.projects.ready()) {
        row.project_id = ticket.project_id
        row.project_entry_id = await s.projects.log({
          projectId: ticket.project_id,
          userId: me,
          workDate,
          hours: row.hours,
          billable: row.billable === 1,
          description: `${ticket.number} · ${row.description || ticket.subject}`.slice(0, 500),
        })
      }
      await t.timeEntries.insert(row)
      ctx.audit.resource(RESOURCE, ticket.id)
      return toTime(row)
    },
  }

  const removeTime: CommandHandlerRegistration<{ id: string; entryId: string }, void> = {
    command: DeleteTicketTime,
    access: LOG,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const entryId = r.text('entryId', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id, entryId }
    },
    async handle({ id, entryId }, ctx) {
      const ticket = await locked(ctx, id)
      const row = await t.timeEntries.lockForUpdate({ id: entryId, ticket_id: ticket.id })
      if (!row) throw new NotFoundError(__('Süre kaydı bulunamadı.'))
      if (row.user_id !== ctx.principal?.userId) throw new ValidationError(__('Yalnızca kendi yazdığınız süreyi silebilirsiniz.'), [])
      if (row.project_entry_id) {
        if (!s.projects.ready()) throw new ValidationError(__('Bu süre projeye de yazılmış; silmek için proje modülü etkin olmalı.'), [])
        await s.projects.remove(row.project_entry_id)
      }
      await t.timeEntries.delete({ id: row.id })
      ctx.audit.resource(RESOURCE, ticket.id)
    },
  }

  const survey: CommandHandlerRegistration<{ id: string; score: number; comment?: string }, void> = {
    command: RecordSurvey,
    access: { permission: 'helpdesk.ticket.survey' },
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const score = r.int('score', { required: true, min: 1, max: 5 }) ?? 0
      const comment = r.text('comment', { max: 2000 }) ?? ''
      r.done()
      return { id, score, comment }
    },
    async handle({ id, score, comment }, ctx) {
      const ticket = await locked(ctx, id)
      if (!['resolved', 'closed'].includes(ticket.status)) throw new ValidationError(__('Puan yalnızca çözülmüş ya da kapanmış bilete yazılır.'), [])
      if (ticket.csat_score !== null) throw new ValidationError(__('Bu bilete puan verilmiş; değiştirilemez.'), [])
      await keepAnswer(t, ctx, ticket, { score, comment: comment ?? '' })
    },
  }
  return [merge, setProject, log, removeTime, survey]
}
