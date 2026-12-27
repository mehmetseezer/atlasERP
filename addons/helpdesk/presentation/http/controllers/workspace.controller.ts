/** Destek · Çalışma alanı: kişinin biletleri, atanmamışlar, süresi yaklaşanlar ve bağlantılar. */
import { __ } from '@atlas/kernel'
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ListMailboxStatuses, ListTicketSlas, ListTickets, ReportSatisfaction, TicketMachine, TicketPriorityOptions } from '../../../contracts/index.ts'
import { slaBadge } from '../ticket-view.ts'
// atlas:imports

interface Tile {
  title: string
  value: string
  icon: string
  href: string
  color?: string
}
const MY_TICKETS = 15
/** Hedefe bu kadar kala "süresi yaklaşan" sayılır */
const SOON_MS = 4 * 3_600_000
const daysAgo = (n: number) => localDate(new Date(Date.now() - n * 86_400_000))
const ACTIVE = ['new', 'open', 'pending_customer']

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const tiles: Tile[] = []
  const links: Array<{ label: string; href: string }> = []
  let mine: Array<{ href: string; number: string; subject: string; status: string; priority: string; sla: ReturnType<typeof slaBadge> }> = []
  if (await ctx.can('helpdesk.ticket.read')) {
    const [tickets, slas] = await Promise.all([ctx.queries.ask(ListTickets, {}), ctx.queries.ask(ListTicketSlas, {})])
    const sla = new Map(slas.map((x) => [x.ticketId, x]))
    const now = new Date()
    const active = tickets.filter((x) => ACTIVE.includes(x.status))
    const dueOf = (id: string) => {
      const x = sla.get(id)
      return !x || x.paused ? '9' : ((x.firstRespondedAt ? x.resolutionDue : x.firstResponseDue) ?? '9')
    }
    const own = active.filter((x) => x.assigneeId === ctx.userId).sort((a, b) => (dueOf(a.id) < dueOf(b.id) ? -1 : 1))
    const waiting = active.filter((x) => !x.assigneeId).length
    const limit = new Date(now.getTime() + SOON_MS).toISOString()
    const pressing = active.filter((x) => dueOf(x.id) <= limit).length
    const today = localDate(now)
    const solved = slas.filter((x) => x.resolvedAt && localDate(new Date(x.resolvedAt)) === today && tickets.some((y) => y.id === x.ticketId && y.status !== 'cancelled')).length
    tiles.push(
      { title: __('Biletlerim'), value: String(own.length), icon: 'ti ti-headset', href: ctx.url('tickets.mine') },
      { title: __('Atanmamış biletler'), value: String(waiting), icon: 'ti ti-user-off', href: ctx.url('tickets.unassigned'), ...(waiting ? { color: 'amber' } : {}) },
      { title: __('Süresi yaklaşan ya da aşan'), value: String(pressing), icon: 'ti ti-clock-exclamation', href: ctx.url('tickets.board'), ...(pressing ? { color: 'rose' } : {}) },
      { title: __('Bugün çözülen'), value: String(solved), icon: 'ti ti-circle-check', href: ctx.url('tickets.index') }
    )
    mine = own.slice(0, MY_TICKETS).map((x) => ({
      href: ctx.url('tickets.show', { id: x.id }),
      number: x.number,
      subject: x.subject,
      status: TicketMachine.states.find((s) => s.id === x.status)?.label ?? x.status,
      priority: TicketPriorityOptions.find((o) => o.value === x.priority)?.label ?? '',
      sla: slaBadge(sla.get(x.id), x.status, now),
    }))
    links.push({ label: __('Ekibimin biletleri'), href: ctx.url('tickets.team') }, { label: __('Tüm biletler'), href: ctx.url('tickets.index') }, { label: __('Bilet panosu'), href: ctx.url('tickets.board') })
  }
  if (await ctx.can('helpdesk.ticket.report')) {
    links.push({ label: __('Bilet raporu'), href: ctx.url('tickets.report-summary') }, { label: __('Memnuniyet raporu'), href: ctx.url('satisfaction.index') })
    const { total } = await ctx.queries.ask(ReportSatisfaction, { group: 'month', from: daysAgo(30) })
    if (total.answered) tiles.push({ title: __('Memnuniyet (son 30 gün)'), value: `${total.average} / 5`, icon: 'ti ti-mood-smile', href: ctx.url('satisfaction.index') })
  }
  if (await ctx.can('helpdesk.mailbox.read')) {
    const broken = (await ctx.queries.ask(ListMailboxStatuses, {})).filter((x) => x.lastError).length
    if (broken) tiles.push({ title: __('Okunamayan posta kutusu'), value: String(broken), icon: 'ti ti-alert-triangle', href: ctx.url('mailboxes.index'), color: 'rose' })
  }
  if (await ctx.can('helpdesk.article.read')) links.push({ label: __('Bilgi bankası'), href: ctx.url('articles.index') })
  // atlas:tiles
  return respond.view('helpdesk::workspace', {
    charts: (await ctx.can('helpdesk.ticket.report')) ? ctx.url('tickets.report-summary') : '', tiles, mine, sideLinks: links.length ? [{ title: __('Kayıtlar'), links }] : [] })
}
