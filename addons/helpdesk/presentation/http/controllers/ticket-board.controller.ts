/** Destek · Biletler: pano ekranı ve kartın taşınması (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ListTickets,
  ListTicketLinkChoices,
  ListTicketSlas,
  GetTicket,
  TicketMachine,
  TakeTicket,
  WaitTicket,
  ResumeTicket,
  ResolveTicket,
  ReopenTicket,
  CloseTicket,
  CancelTicket,
  TicketPriorityOptions,
  type TicketDto,
} from '../../../contracts/index.ts'
import { formFailure, type FormFailure } from '../form-errors.ts'
import { slaBadge } from '../ticket-view.ts'
import { ticketMine, ticketViews } from './ticket.controller.ts'

const PREFIX = 'tickets'
interface Option {
  readonly value: string
  readonly label: string
}
/** Bağlı kaydı görme izni olmayan kullanıcıda etiket boş kalır; ekran yine açılır. */
async function readable(load: () => Promise<Option[]>): Promise<Option[]> {
  try {
    return await load()
  } catch (error) {
    if (error instanceof AuthorizationError) return []
    throw error
  }
}
const labelOf = (options: readonly Option[], value: string | null) => options.find((o) => o.value === value)?.label ?? ''
const initials = (name: string) => name.split(' ').filter(Boolean).slice(0, 2).map((w) => w[0]!.toLocaleUpperCase('tr-TR')).join('')

export async function board(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [all, canCreate, canMove, contactsPartner, baseUser, slas] = await Promise.all([
    ctx.queries.ask(ListTickets, {}),
    ctx.can('helpdesk.ticket.create'),
    Promise.all(TicketMachine.transitions.map((t) => ctx.can(`helpdesk.ticket.${t.id}`))).then((x) => x.some(Boolean)),
    readable(() => ctx.queries.ask(ListTicketLinkChoices, { source: 'contactsPartner' })),
    readable(() => ctx.queries.ask(ListTicketLinkChoices, { source: 'baseUser' })),
    ctx.queries.ask(ListTicketSlas, {}),
  ])
  const sla = new Map(slas.map((x) => [x.ticketId, x]))
  const rows = ticketMine(ctx, all)
  const card = (d: TicketDto) => {
    const badge = slaBadge(sla.get(d.id), d.status)
    return {
      id: d.id,
      code: d.number || ' ',
      title: d.subject,
      href: ctx.url(`${PREFIX}.show`, { id: d.id }),
      subtitle: [labelOf(contactsPartner, d.partnerId), labelOf(TicketPriorityOptions, d.priority)].filter(Boolean).join(' · '),
      ownerName: labelOf(baseUser, d.assigneeId),
      initials: initials(labelOf(baseUser, d.assigneeId)),
      ...(badge ? { badgeText: badge.text, badgeColor: badge.variant, badgeIcon: 'ti ti-clock' } : {}),
    }
  }
  const column = (id: string, title: string, list: readonly TicketDto[]) => ({
    id,
    title,
    items: list.map(card),
  })
  return respond.view('helpdesk::tickets/board', {
    columns: TicketMachine.states.map((s) => column(s.id, s.label, rows.filter((d) => d.status === s.id))),
    count: rows.length,
    canCreate,
    views: ticketViews(ctx, 'board'),
    links: { create: ctx.url(`${PREFIX}.new`), move: canMove ? ctx.url(`${PREFIX}.board`).replace(/board$/, ':id/move') : '' },
  })
}

const refused = (f: FormFailure): HttpResponse =>
  respond.json({ error: { message: f.message, fields: f.fields } }, 422)

/** Sürüklenen kart: reddedilirse kart eski sütununa döner ve neden gösterilir. */
export async function move(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    const record = await ctx.queries.ask(GetTicket, { id: ctx.params.id! })
    // Sütun değiştirmek, iki durum arasındaki düğmeye basmaktır.
    const step = TicketMachine.transitions.find((t) => t.to === ctx.body.status && (t.from as readonly string[]).includes(record.status))
    if (!step) return refused({ message: __('Kayıt bu iki durum arasında doğrudan taşınamaz.'), fields: {} })
    const moved = await ctx.commands.dispatch(TRANSITIONS[step.id], { id: record.id, version: record.version })
    return respond.json({ ok: true, column: moved.status })
  } catch (error) {
    return refused(formFailure(error))
  }
}

const TRANSITIONS = {
  'take': TakeTicket,
  'wait': WaitTicket,
  'resume': ResumeTicket,
  'resolve': ResolveTicket,
  'reopen': ReopenTicket,
  'close': CloseTicket,
  'cancel': CancelTicket,
} as const
