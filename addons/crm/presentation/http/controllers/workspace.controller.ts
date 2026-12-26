/** Müşteri ilişkileri · Çalışma alanı: geciken aktiviteler, açık fırsatlar, bekleyen adaylar ve bağlantılar. */
import {
  localDate,
  respond,
  workspaceList,
  type HttpRequestContext,
  type HttpResponse,
  type WorkspaceList,
  type WorkspaceTile,
} from '@atlas/sdk'
import { ActivityKindOptions, LeadMachine, ListActivities, ListLeads, ListOpportunities, ListStages } from '../../../contracts/index.ts'
// atlas:imports


const DAY = 86_400_000
const dmy = (iso: string | null) => (iso ? iso.slice(0, 10).split('-').reverse().join('.') : '')
const money = (value: string | null) => (value ? Number(value).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 2 }) : '')
const LINKS = [
  ['crm.lead.read', 'leads.index', 'Adaylar'],
  ['crm.opportunity.read', 'opportunities.index', 'Fırsatlar'],
  ['crm.activity.read', 'activities.index', 'Aktiviteler'],
  ['crm.campaign.read', 'campaigns.index', 'Kampanyalar'],
  ['crm.overview-page.read', 'pages.overview', 'CRM panosu'],
  ['crm.web-form.read', 'web-forms.index', 'Web formları'],
  ['crm.scoring-rule.read', 'scoring-rules.index', 'Puanlama kuralları'],
  ['crm.stage.read', 'stages.index', 'Aşamalar'],
  ['crm.source.read', 'sources.index', 'Kaynaklar'],
  ['crm.lost-reason.read', 'lost-reasons.index', 'Kayıp nedenleri'],
] as const

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const tiles: WorkspaceTile[] = []
  const lists: WorkspaceList[] = []
  const allowed = await Promise.all(LINKS.map(([permission]) => ctx.can(permission)))
  const links: Array<{ label: string; href: string }> = LINKS.flatMap(([, route, label], i) => (allowed[i] ? [{ label, href: ctx.url(route) }] : []))
  const today = localDate(new Date())
  if (await ctx.can('crm.activity.read')) {
    const href = ctx.url('activities.index')
    const week = localDate(new Date(Date.now() + 7 * DAY))
    const planned = (await ctx.queries.ask(ListActivities, {})).filter((a) => a.status === 'planned').sort((a, b) => a.dueOn.localeCompare(b.dueOn))
    const late = planned.filter((a) => a.dueOn.slice(0, 10) < today)
    const soon = planned.filter((a) => a.dueOn.slice(0, 10) >= today && a.dueOn.slice(0, 10) <= week)
    const row = (a: (typeof planned)[number]) => ({
      href: ctx.url('activities.show', { id: a.id }),
      cells: [a.subject, ActivityKindOptions.find((k) => k.value === a.kind)?.label ?? a.kind, dmy(a.dueOn)],
    })
    tiles.push(
      { title: 'Geciken aktiviteler', value: String(late.length), icon: 'ti ti-clock-exclamation', href: '#late', alert: late.length > 0 },
      { title: '7 gün içindeki aktiviteler', value: String(soon.length), icon: 'ti ti-calendar-event', href: '#soon' }
    )
    lists.push(
      workspaceList('late', 'Geciken aktiviteler', ['Konu', 'Tür', 'Tarih'], late, row, { more: href, empty: 'Geciken aktivite yok.' }),
      workspaceList('soon', 'Yaklaşan aktiviteler', ['Konu', 'Tür', 'Tarih'], soon, row, { more: href, empty: '7 gün içinde planlı aktivite yok.' })
    )
  }
  if (await ctx.can('crm.opportunity.read')) {
    const href = ctx.url('opportunities.index')
    const stages = new Map((await ctx.can('crm.stage.read')) ? (await ctx.queries.ask(ListStages, {})).map((x) => [x.id, x.name]) : [])
    const open = (await ctx.queries.ask(ListOpportunities, {}))
      .filter((o) => o.status === 'open' || o.status === 'quoted')
      .sort((a, b) => (a.expectedClose ?? '9').localeCompare(b.expectedClose ?? '9'))
    const overdue = open.filter((o) => o.expectedClose && o.expectedClose < today).length
    tiles.push(
      { title: 'Açık fırsatlar', value: String(open.length), icon: 'ti ti-target-arrow', href: '#open' },
      { title: 'Kapanış tarihi geçen fırsatlar', value: String(overdue), icon: 'ti ti-calendar-due', href: '#open', alert: overdue > 0 }
    )
    lists.push(
      workspaceList(
        'open',
        'Açık fırsatlar',
        ['Fırsat', 'Ad', 'Aşama', 'Beklenen kapanış', '#Beklenen gelir'],
        open,
        (o) => ({
          href: ctx.url('opportunities.show', { id: o.id }),
          cells: [
            o.number,
            o.name,
            stages.get(o.stageId) ?? '',
            o.expectedClose && o.expectedClose < today ? { text: `${dmy(o.expectedClose)} geçti`, badge: 'danger' } : dmy(o.expectedClose),
            money(o.expectedRevenue),
          ],
        }),
        { more: href, empty: 'Açık fırsat yok.' }
      )
    )
  }
  if (await ctx.can('crm.lead.read')) {
    const waiting = (await ctx.queries.ask(ListLeads, {}))
      .filter((l) => l.status === 'new' || l.status === 'contacted' || l.status === 'qualified')
      .sort((a, b) => (b.score ?? 0) - (a.score ?? 0))
    tiles.push({ title: 'Bekleyen adaylar', value: String(waiting.length), icon: 'ti ti-user-plus', href: '#leads' })
    lists.push(
      workspaceList(
        'leads',
        'Bekleyen adaylar',
        ['Aday', 'Başlık', 'Firma', 'Durum', '#Puan'],
        waiting,
        (l) => ({
          href: ctx.url('leads.show', { id: l.id }),
          cells: [l.number, l.title, l.companyName || l.contactName, LeadMachine.states.find((x) => x.id === l.status)?.label ?? l.status, l.score === null ? '' : String(l.score)],
        }),
        { more: ctx.url('leads.index'), empty: 'İşlem bekleyen aday yok.' }
      )
    )
  }
  // atlas:tiles
  return respond.view('crm::workspace', {
    workspace: {
      title: 'Müşteri ilişkileri',
      groups: [
        {
          caption: 'Kayıt',
          items: [
            ...((await ctx.can('crm.lead.create')) ? [{ text: 'Yeni aday', icon: 'ti ti-plus', variant: 'primary', href: ctx.url('leads.new') }] : []),
            ...((await ctx.can('crm.opportunity.create')) ? [{ text: 'Yeni fırsat', icon: 'ti ti-target-arrow', href: ctx.url('opportunities.new') }] : []),
          ],
        },
      ],
      tiles,
      lists,
      charts: (await ctx.can('crm.opportunity.report')) ? ctx.url('opportunities.report-pipeline') : [],
      links: links.length ? [{ title: 'Kayıtlar', links }] : [],
    },
  })
}
