/** Destek · Çalışma alanı: kişinin biletleri, atanmamışlar, süresi yaklaşanlar ve bağlantılar. */
import {
  localDate,
  respond,
  workspaceList,
  type HttpRequestContext,
  type HttpResponse,
  type WorkspaceList,
  type WorkspaceTile,
} from '@atlas/sdk'
import { ListMailboxStatuses, ListTicketSlas, ListTickets, ReportSatisfaction, TicketMachine, TicketPriorityOptions } from '../../../contracts/index.ts'
import { slaBadge } from '../ticket-view.ts'
// atlas:imports

/** Hedefe bu kadar kala "süresi yaklaşan" sayılır */
const SOON_MS = 4 * 3_600_000
const daysAgo = (n: number) => localDate(new Date(Date.now() - n * 86_400_000))
const ACTIVE = ['new', 'open', 'pending_customer']

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const tiles: WorkspaceTile[] = []
  const links: Array<{ label: string; href: string }> = []
  const lists: WorkspaceList[] = []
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
    const unassigned = active.filter((x) => !x.assigneeId)
    const waiting = unassigned.length
    const limit = new Date(now.getTime() + SOON_MS).toISOString()
    const urgent = active.filter((x) => dueOf(x.id) <= limit).sort((a, b) => (dueOf(a.id) < dueOf(b.id) ? -1 : 1))
    const pressing = urgent.length
    const today = localDate(now)
    const solved = slas.filter((x) => x.resolvedAt && localDate(new Date(x.resolvedAt)) === today && tickets.some((y) => y.id === x.ticketId && y.status !== 'cancelled')).length
    tiles.push(
      { title: 'Biletlerim', value: String(own.length), icon: 'ti ti-headset', href: '#mine' },
      { title: 'Atanmamış biletler', value: String(waiting), icon: 'ti ti-user-off', href: '#unassigned', ...(waiting ? { color: 'amber' } : {}) },
      { title: 'Süresi yaklaşan ya da aşan', value: String(pressing), icon: 'ti ti-clock-exclamation', href: '#urgent', ...(pressing ? { color: 'rose' } : {}) },
      { title: 'Bugün çözülen', value: String(solved), icon: 'ti ti-circle-check', href: ctx.url('tickets.index') }
    )
    const row = (x: (typeof tickets)[number]) => {
      const badge = slaBadge(sla.get(x.id), x.status, now)
      return {
        href: ctx.url('tickets.show', { id: x.id }),
        cells: [
          x.number,
          x.subject,
          TicketPriorityOptions.find((o) => o.value === x.priority)?.label ?? '',
          TicketMachine.states.find((s) => s.id === x.status)?.label ?? x.status,
          badge ? { text: badge.text, badge: badge.variant } : '',
        ],
      }
    }
    const heads = ['Bilet no', 'Konu', 'Öncelik', 'Durum', 'SLA hedefi']
    lists.push(
      workspaceList('mine', 'Biletlerim', heads, own, row, { more: ctx.url('tickets.mine'), empty: 'Size atanmış açık bilet yok.' }),
      workspaceList('unassigned', 'Atanmamış biletler', heads, unassigned, row, { more: ctx.url('tickets.unassigned'), empty: 'Atanmamış bilet yok.' }),
      workspaceList('urgent', 'Süresi yaklaşan ya da aşan', heads, urgent, row, { more: ctx.url('tickets.board'), empty: 'SLA süresi yaklaşan bilet yok.' })
    )
    links.push({ label: 'Ekibimin biletleri', href: ctx.url('tickets.team') }, { label: 'Tüm biletler', href: ctx.url('tickets.index') }, { label: 'Bilet panosu', href: ctx.url('tickets.board') })
  }
  if (await ctx.can('helpdesk.ticket.report')) {
    links.push({ label: 'Bilet raporu', href: ctx.url('tickets.report-summary') }, { label: 'Memnuniyet raporu', href: ctx.url('satisfaction.index') })
    const { total } = await ctx.queries.ask(ReportSatisfaction, { group: 'month', from: daysAgo(30) })
    if (total.answered) tiles.push({ title: 'Memnuniyet (son 30 gün)', value: `${total.average} / 5`, icon: 'ti ti-mood-smile', href: ctx.url('satisfaction.index') })
  }
  if (await ctx.can('helpdesk.mailbox.read')) {
    const broken = (await ctx.queries.ask(ListMailboxStatuses, {})).filter((x) => x.lastError).length
    if (broken) tiles.push({ title: 'Okunamayan posta kutusu', value: String(broken), icon: 'ti ti-alert-triangle', href: ctx.url('mailboxes.index'), color: 'rose' })
  }
  if (await ctx.can('helpdesk.article.read')) links.push({ label: 'Bilgi bankası', href: ctx.url('articles.index') })
  // atlas:tiles
  return respond.view('helpdesk::workspace', {
    workspace: {
      title: 'Destek',
      groups: [{ caption: 'Kayıt', items: (await ctx.can('helpdesk.ticket.create')) ? [{ text: 'Yeni bilet', icon: 'ti ti-plus', variant: 'primary', href: ctx.url('tickets.new') }] : [] }],
      tiles,
      lists,
      charts: (await ctx.can('helpdesk.ticket.report')) ? ctx.url('tickets.report-summary') : [],
      links: links.length ? [{ title: 'Kayıtlar', links }] : [],
    },
  })
}
