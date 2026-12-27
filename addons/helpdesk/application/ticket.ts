/**
 * Biletler: oluştur, güncelle, sil, liste ve kayıt (üreten: atlas make:entity).
 * İş kuralları bu dosyaya eklenir; şablon yalnızca doğrulama ve kalıcılığı kurar.
 */
import { ConflictError, NotFoundError, ValidationError, __ } from '@atlas/kernel'
import {
  ID,
  InputReader,
  openStates,
  readPageRequest,
  tablePage,
  type CommandHandlerRegistration,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
} from '@atlas/sdk'
import {
  CreateTicket,
  DeleteTicket,
  GetTicket,
  ListTickets,
  UpdateTicket,
  TakeTicket,
  WaitTicket,
  ResumeTicket,
  ResolveTicket,
  ReopenTicket,
  CloseTicket,
  CancelTicket,
  TicketMachine,
  PageTickets,
  type TicketChannel,
  type TicketPriority,
  type TicketDto,
  type TicketInput,
  type TicketListName,
} from '../contracts/index.ts'
import { assertAssignable, visibleTicket, ticketList, ticketScope } from './access.ts'
import { changeTicket, openTicket, type HelpdeskDeps } from './flow.ts'
import { toTicket } from './ticket-row.ts'
import type { TicketRow } from './rows.ts'
import type { HelpdeskTables } from './tables.ts'
import { EMAIL } from '../domain/mail.ts'

export { TicketSequence, toTicket } from './ticket-row.ts'
export type { TicketRow } from './rows.ts'

const READ = { permission: 'helpdesk.ticket.read' } as const
const CREATE = { permission: 'helpdesk.ticket.create' } as const
const UPDATE = { permission: 'helpdesk.ticket.update' } as const
const DELETE = { permission: 'helpdesk.ticket.delete' } as const
const RESOURCE = 'helpdesk.ticket'

/** Girdiyi doğrular ve temizler; hatalar `r.issues` içinde toplanır. */
export function readTicketInput(r: InputReader): TicketInput {
  const subject = r.text('subject', { required: true, max: 200 }) ?? ''
  const description = r.text('description', { max: 2000 }) ?? ''
  const channel = r.text('channel', { required: true, pattern: /^(email|phone|portal|web)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const partnerId = r.text('partnerId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const requesterName = r.text('requesterName', { max: 200 }) ?? ''
  const requesterEmail = (r.text('requesterEmail', { max: 200, pattern: EMAIL, patternMessage: __('geçerli bir e-posta adresi değil') }) ?? '').toLowerCase()
  const categoryId = r.text('categoryId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const priority = r.text('priority', { pattern: /^(low|normal|high|urgent)$/, patternMessage: __('listeden bir değer seçin') }) || undefined
  const teamId = r.text('teamId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const assigneeId = r.text('assigneeId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  const tags = r.text('tags', { max: 200 }) ?? ''
  const relatedTicketId = r.text('relatedTicketId', { pattern: ID, patternMessage: __('listeden bir kayıt seçin') }) || undefined
  return {
    subject,
    description,
    channel: channel as TicketChannel,
    ...(partnerId !== undefined ? { partnerId } : {}),
    requesterName,
    requesterEmail,
    ...(categoryId !== undefined ? { categoryId } : {}),
    ...(priority !== undefined ? { priority: priority as TicketPriority } : {}),
    ...(teamId !== undefined ? { teamId } : {}),
    ...(assigneeId !== undefined ? { assigneeId } : {}),
    tags,
    ...(relatedTicketId !== undefined ? { relatedTicketId } : {}),
  }
}

const columnsOf = (input: TicketInput) => ({
    subject: input.subject,
    description: input.description ?? '',
    channel: input.channel,
    partner_id: input.partnerId ?? null,
    requester_name: input.requesterName ?? '',
    requester_email: input.requesterEmail ?? '',
    category_id: input.categoryId ?? null,
    priority: input.priority ?? null,
    team_id: input.teamId ?? null,
    assignee_id: input.assigneeId ?? null,
    tags: input.tags ?? '',
    related_ticket_id: input.relatedTicketId ?? null,
})

/** Girdideki `custom` nesnesini (alan kodu → değer) taşır; doğrulama Core özel alan servisindedir. */
function withCustom<T extends TicketInput>(value: T, input: unknown): T {
  const custom = input && typeof input === 'object' ? (input as { custom?: unknown }).custom : undefined
  if (custom === undefined) return value
  if (!custom || typeof custom !== 'object' || Array.isArray(custom))
    throw new ValidationError(__('Geçersiz girdi'), [{ path: 'custom', message: __('alan kodu → değer nesnesi olmalı') }])
  return { ...value, custom: custom as Record<string, unknown> }
}

/** Bağlı kaydı kimliğiyle bulur; composition root bağlar (infrastructure/adapters/ticket-refs.ts). */
export interface TicketRefs {
  partnerId(id: string): Promise<unknown>
  categoryId(id: string): Promise<unknown>
  teamId(id: string): Promise<unknown>
  assigneeId(id: string): Promise<unknown>
  relatedTicketId(id: string): Promise<unknown>
}

/** Bağlantı alanları var olan kayıtları göstermeli; güncellemede yalnızca değişen bağlantı denetlenir. Kullanıcının kendisi, kullanıcı listesini görme izni olmasa da seçilebilir. */
async function assertRefs(refs: TicketRefs, input: TicketInput, before?: TicketRow, me?: string | null) {
  const links = [
    { path: 'partnerId', value: input.partnerId, old: before?.partner_id, find: refs.partnerId },
    { path: 'categoryId', value: input.categoryId, old: before?.category_id, find: refs.categoryId },
    { path: 'teamId', value: input.teamId, old: before?.team_id, find: refs.teamId },
    { path: 'assigneeId', value: input.assigneeId, old: before?.assignee_id, find: (id: string) => (id === me ? Promise.resolve(true) : refs.assigneeId(id)) },
    { path: 'relatedTicketId', value: input.relatedTicketId, old: before?.related_ticket_id, find: refs.relatedTicketId },
  ]
  const issues: Array<{ path: string; message: string }> = []
  for (const { path, value, old, find } of links) {
    if (!value || value === old) continue
    const found = await find(value).catch((error: unknown) => {
      if (error instanceof NotFoundError) return undefined
      throw error
    })
    if (!found) issues.push({ path, message: __('kayıt bulunamadı') })
  }
  if (issues.length) throw new ValidationError(__('Geçersiz girdi'), issues)
}

const statusLabel = (id: string) => TicketMachine.states.find((st) => st.id === id)?.label ?? id

function assertEditable(row: TicketRow) {
  if (!(TicketMachine.editable as readonly string[]).includes(row.status))
    throw new ValidationError(__('"{status}" durumundaki kayıt değiştirilemez.', { status: statusLabel(row.status) }), [])
}

/** Silme yalnızca başlangıç durumunda. */
function assertDeletable(row: TicketRow) {
  if (row.status !== TicketMachine.initial)
    throw new ValidationError(__('Yalnızca "{initial}" durumundaki kayıt silinebilir (şu an: {status}).', { initial: statusLabel(TicketMachine.initial), status: statusLabel(row.status) }), [])
}

/** Durum geçişi: kaynak durumu denetler, durumu sürüm kontrolüyle yazar, audit'e işler. */
function transition(
  d: HelpdeskDeps,
  command: CommandHandlerRegistration<{ id: string; version: number }, TicketDto>['command'],
  id: (typeof TicketMachine.transitions)[number]['id']
): CommandHandlerRegistration<{ id: string; version: number }, TicketDto> {
  const { t } = d
  const step = TicketMachine.transitions.find((x) => x.id === id)!
  return {
    command: command,
    access: { permission: `helpdesk.ticket.${id}` },
    validate(input) {
      const r = new InputReader(input)
      const recordId = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      r.done()
      return { id: recordId, version }
    },
    async handle(input, ctx) {
      const before = await t.tickets.lockForUpdate({ id: input.id })
      if (!before || !(await visibleTicket(ctx, t))(before)) throw new NotFoundError(__('Bilet bulunamadı.'))
      if (!(step.from as readonly string[]).includes(before.status))
        throw new ValidationError(__('"{label}" bu durumda yapılamaz (şu an: {status}).', { label: step.label, status: statusLabel(before.status) }), [])
      // Sahipsiz bileti işleme alan kişi üstlenmiş olur
      const me = ctx.principal?.kind === 'system' ? null : ctx.principal?.userId
      const claim = !before.assignee_id && me && id !== 'cancel' ? { assignee_id: me } : {}
      return toTicket(await changeTicket(d, ctx, before, { status: step.to, ...claim }, id, { version: input.version }))
    },
  }
}

export function ticketQueryHandlers(t: HelpdeskTables) {
  const list: QueryHandlerRegistration<Record<string, never>, TicketDto[]> = {
    query: ListTickets,
    access: READ,
    async handle(_input, ctx) {
      return (await t.tickets.find({}, { orderBy: [['created_at', 'desc']] })).filter(await visibleTicket(ctx, t)).map(toTicket)
    },
  }
  const page: QueryHandlerRegistration<{ list: TicketListName; grid: PageRequest }, PageResult<TicketDto>> = {
    query: PageTickets,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const list = (r.text('list', { pattern: /^(all|mine|team|unassigned)$/ }) || 'all') as TicketListName
      const grid = readPageRequest(r)
      r.done()
      return { list, grid }
    },
    async handle({ list, grid }, ctx) {
      const found = await tablePage<TicketRow>(
        t.tickets,
        {
          where: await ticketList(ctx, t, list),
          anyOf: [await ticketScope(ctx, t)],
          views: { mine: [{ assignee_id: ctx.principal?.userId ?? '' }], open: [{ status: { in: openStates(TicketMachine) } }] }, orderBy: [['created_at', 'desc']],
        },
        grid,
        {
          number: 'number',
          subject: 'subject',
          teamId: 'team_id',
          assigneeId: 'assignee_id',
          // Cariye bağlanmamış bilette müşteri sütununda talep sahibi yazar.
          partnerId: ({ term, ids }) => [
            { partner_id: { in: ids } },
            { partner_id: null, requester_name: { startsWith: term } },
            { partner_id: null, requester_name: '', requester_email: { startsWith: term } },
          ],
        }
      )
      return { ...found, rows: found.rows.map(toTicket) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, TicketDto> = {
    query: GetTicket,
    access: READ,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await t.tickets.findOne({ id: input.id })
      if (!row || !(await visibleTicket(ctx, t))(row)) throw new NotFoundError(__('Bilet bulunamadı.'))
      return toTicket(row)
    },
  }
  return [list, page, get]
}

export function ticketCommandHandlers(d: HelpdeskDeps, refs: TicketRefs) {
  const { t } = d
  const create: CommandHandlerRegistration<TicketInput, TicketDto> = {
    command: CreateTicket,
    access: CREATE,
    validate(input) {
      const r = new InputReader(input)
      const value = withCustom(readTicketInput(r), input)
      r.done()
      return value
    },
    async handle(input, ctx) {
      await assertAssignable(ctx, input.assigneeId ?? null, null)
      await assertRefs(refs, input, undefined, ctx.principal?.userId)
      const row = await openTicket(d, ctx, columnsOf(input))
      if (input.custom) await ctx.customFields.set(RESOURCE, row.id, input.custom, { complete: true })
      return toTicket(row)
    },
  }

  const update: CommandHandlerRegistration<TicketInput & { id: string; version: number }, TicketDto> = {
    command: UpdateTicket,
    access: UPDATE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const value = withCustom(readTicketInput(r), input)
      r.done()
      return { ...value, id, version }
    },
    async handle(input, ctx) {
      const before = await t.tickets.lockForUpdate({ id: input.id })
      if (!before || !(await visibleTicket(ctx, t))(before)) throw new NotFoundError(__('Bilet bulunamadı.'))
      assertEditable(before)
      await assertAssignable(ctx, input.assigneeId ?? null, before.assignee_id)
      if (input.relatedTicketId === before.id)
        throw new ValidationError(__('Geçersiz girdi'), [{ path: 'relatedTicketId', message: __('kayıt kendisine bağlanamaz') }])
      await assertRefs(refs, input, before, ctx.principal?.userId)
      const after = await changeTicket(d, ctx, before, columnsOf(input), 'update', { version: input.version })
      if (input.custom) await ctx.customFields.set(RESOURCE, before.id, input.custom, { complete: true })
      return toTicket(after)
    },
  }

  const remove: CommandHandlerRegistration<{ id: string }, void> = {
    command: DeleteTicket,
    access: DELETE,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      r.done()
      return { id }
    },
    async handle(input, ctx) {
      const row = await t.tickets.lockForUpdate({ id: input.id })
      if (!row || !(await visibleTicket(ctx, t))(row)) throw new NotFoundError(__('Bilet bulunamadı.'))
      assertDeletable(row)
      try {
        if ((await t.timeEntries.count({ ticket_id: row.id })) || (await t.tickets.count({ merged_into_id: row.id })))
          throw new ValidationError(__('Süre yazılmış ya da başka bilet birleştirilmiş bilet silinmez; iptal edebilirsiniz.'), [])
        await t.clocks.delete({ ticket_id: row.id })
        await t.messages.delete({ ticket_id: row.id })
        await t.tickets.delete({ id: row.id })
      } catch (error) {
        // Bu kayda bağlanan kayıtlar (REFERENCES) silmeyi engeller.
        if (error instanceof ConflictError)
          throw new ConflictError(__('Bu kayıt başka kayıtlarda kullanılıyor; silinemez.'), { cause: error })
        throw error
      }
      await ctx.customFields.remove(RESOURCE, row.id)
      ctx.audit.resource(RESOURCE, row.id)
    },
  }

  return [create, update, remove, transition(d, TakeTicket, 'take'), transition(d, WaitTicket, 'wait'), transition(d, ResumeTicket, 'resume'), transition(d, ResolveTicket, 'resolve'), transition(d, ReopenTicket, 'reopen'), transition(d, CloseTicket, 'close'), transition(d, CancelTicket, 'cancel')]
}
