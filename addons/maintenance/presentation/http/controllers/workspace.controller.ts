/** Bakım · Çalışma alanı: duran ekipman, geciken bakım, bekleyen bildirim ve kişinin iş emirleri. */
import {
  localDate,
  respond,
  workspaceList,
  type HttpRequestContext,
  type HttpResponse,
  type WorkspaceList,
  type WorkspaceTile,
} from '@atlas/sdk'
import { ListEquipmentList, ListRequests, ListWorkOrders, WorkOrderMachine, WorkOrderPriorityOptions } from '../../../contracts/index.ts'
// atlas:imports

const ACTIVE = ['draft', 'scheduled', 'in_progress', 'waiting_parts']
const PRIORITY = WorkOrderPriorityOptions.map((o) => o.value as string)
const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const tiles: WorkspaceTile[] = []
  const links: Array<{ label: string; href: string }> = []
  const lists: WorkspaceList[] = []
  const equipment = (await ctx.can('maintenance.equipment.read')) ? await ctx.queries.ask(ListEquipmentList, {}) : []
  const names = new Map(equipment.map((e) => [e.id, `${e.code} · ${e.name}`]))
  if (await ctx.can('maintenance.equipment.read')) {
    const down = equipment.filter((e) => e.status === 'down')
    tiles.push({ title: 'Arızalı ekipman', value: String(down.length), icon: 'ti ti-tool', href: '#stopped', ...(down.length ? { color: 'rose' } : {}) })
    lists.push(
      workspaceList(
        'stopped',
        'Arızalı ekipman',
        ['Ekipman', 'Neden'],
        down,
        (e) => ({ href: ctx.url('equipment-list.show', { id: e.id }), cells: [`${e.code} · ${e.name}`, e.downReason] }),
        { more: ctx.url('equipment-list.index'), empty: 'Arızalı ekipman yok.' }
      )
    )
    links.push({ label: 'Ekipmanlar', href: ctx.url('equipment-list.index') })
  }
  if (await ctx.can('maintenance.work-order.read')) {
    const today = localDate(new Date())
    const active = (await ctx.queries.ask(ListWorkOrders, {})).filter((o) => ACTIVE.includes(o.status))
    const dateOf = (o: (typeof active)[number]) => o.plannedStart ?? o.dueOn ?? ''
    const overdue = active.filter((o) => o.dueOn !== null && o.dueOn < today).sort((a, b) => a.dueOn!.localeCompare(b.dueOn!))
    const late = overdue.length
    const parts = active.filter((o) => o.status === 'waiting_parts')
    const waiting = parts.length
    const own = active
      .filter((o) => o.technicianId === ctx.userId)
      .sort((a, b) => PRIORITY.indexOf(b.priority) - PRIORITY.indexOf(a.priority) || (dateOf(a) || '9').localeCompare(dateOf(b) || '9'))
    const board = ctx.url('work-orders.board')
    tiles.push(
      { title: 'İş emirlerim', value: String(own.length), icon: 'ti ti-user-check', href: '#mine' },
      { title: 'Geciken bakım', value: String(late), icon: 'ti ti-clock-exclamation', href: '#late', ...(late ? { color: 'rose' } : {}) },
      { title: 'Parça bekleyen', value: String(waiting), icon: 'ti ti-package', href: '#parts', ...(waiting ? { color: 'amber' } : {}) }
    )
    const row = (o: (typeof active)[number]) => {
      const date = dmy(dateOf(o) || null)
      return {
        href: ctx.url('work-orders.show', { id: o.id }),
        cells: [
          o.number,
          o.subject,
          names.get(o.equipmentId) ?? '',
          WorkOrderPriorityOptions.find((x) => x.value === o.priority)?.label ?? '',
          WorkOrderMachine.states.find((s) => s.id === o.status)?.label ?? o.status,
          o.dueOn !== null && o.dueOn < today ? { text: `${date} gecikti`, badge: 'danger' } : date,
        ],
      }
    }
    const heads = ['İş emri', 'Konu', 'Ekipman', 'Öncelik', 'Durum', 'Tarih']
    const all = ctx.url('work-orders.index')
    lists.unshift(
      workspaceList('mine', 'İş emirlerim', heads, own, row, { more: board, empty: 'Size atanmış açık iş emri yok.' }),
      workspaceList('late', 'Geciken bakımlar', heads, overdue, row, { more: all, empty: 'Geciken bakım yok.' }),
      workspaceList('parts', 'Parça bekleyenler', heads, parts, row, { more: board, empty: 'Parça bekleyen iş emri yok.' })
    )
    links.push({ label: 'Bakım iş emirleri', href: ctx.url('work-orders.index') }, { label: 'Bakım panosu', href: board }, { label: 'Bakım takvimi', href: ctx.url('work-orders.calendar') })
  }
  if (await ctx.can('maintenance.request.read')) {
    const open = (await ctx.queries.ask(ListRequests, {})).filter((r) => r.status === 'new').length
    tiles.push({ title: 'Bekleyen bildirim', value: String(open), icon: 'ti ti-alert-triangle', href: ctx.url('requests.index'), ...(open ? { color: 'amber' } : {}) })
    links.push({ label: 'Arıza bildirimleri', href: ctx.url('requests.index') })
  }
  if (await ctx.can('maintenance.plan.read')) links.push({ label: 'Bakım planları', href: ctx.url('plans.index') })
  if (await ctx.can('maintenance.equipment.report')) links.push({ label: 'Ekipman performansı', href: ctx.url('equipment-list.performance') })
  // atlas:tiles
  return respond.view('maintenance::workspace', {
    workspace: {
      title: 'Bakım',
      groups: [
        {
          caption: 'Bildirim',
          items: (await ctx.can('maintenance.request.create')) ? [{ text: 'Arıza bildir', icon: 'ti ti-alert-triangle', variant: 'primary', href: ctx.url('requests.new') }] : [],
        },
      ],
      tiles,
      lists,
      charts: (await ctx.can('maintenance.work-order.report')) ? ctx.url('work-orders.report-summary') : [],
      links: links.length ? [{ title: 'Kayıtlar', links }] : [],
    },
  })
}
