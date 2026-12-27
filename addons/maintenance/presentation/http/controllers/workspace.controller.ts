/** Bakım · Çalışma alanı: duran ekipman, geciken bakım, bekleyen bildirim ve kişinin iş emirleri. */
import { __ } from '@atlas/kernel'
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ListEquipmentList, ListRequests, ListWorkOrders, WorkOrderMachine, WorkOrderPriorityOptions } from '../../../contracts/index.ts'
// atlas:imports

interface Tile {
  title: string
  value: string
  icon: string
  href: string
  color?: string
}
const MY_ORDERS = 15
const ACTIVE = ['draft', 'scheduled', 'in_progress', 'waiting_parts']
const PRIORITY = WorkOrderPriorityOptions.map((o) => o.value as string)
const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const tiles: Tile[] = []
  const links: Array<{ label: string; href: string }> = []
  let mine: Array<{ href: string; number: string; subject: string; equipment: string; priority: string; status: string; date: string; late: boolean }> = []
  let stopped: Array<{ href: string; name: string; reason: string }> = []
  const equipment = (await ctx.can('maintenance.equipment.read')) ? await ctx.queries.ask(ListEquipmentList, {}) : []
  const names = new Map(equipment.map((e) => [e.id, `${e.code} · ${e.name}`]))
  if (await ctx.can('maintenance.equipment.read')) {
    const down = equipment.filter((e) => e.status === 'down')
    tiles.push({ title: __('Arızalı ekipman'), value: String(down.length), icon: 'ti ti-tool', href: ctx.url('equipment-list.index'), ...(down.length ? { color: 'rose' } : {}) })
    stopped = down.map((e) => ({ href: ctx.url('equipment-list.show', { id: e.id }), name: `${e.code} · ${e.name}`, reason: e.downReason }))
    links.push({ label: __('Ekipmanlar'), href: ctx.url('equipment-list.index') })
  }
  if (await ctx.can('maintenance.work-order.read')) {
    const today = localDate(new Date())
    const active = (await ctx.queries.ask(ListWorkOrders, {})).filter((o) => ACTIVE.includes(o.status))
    const dateOf = (o: (typeof active)[number]) => o.plannedStart ?? o.dueOn ?? ''
    const late = active.filter((o) => o.dueOn !== null && o.dueOn < today).length
    const waiting = active.filter((o) => o.status === 'waiting_parts').length
    const own = active
      .filter((o) => o.technicianId === ctx.userId)
      .sort((a, b) => PRIORITY.indexOf(b.priority) - PRIORITY.indexOf(a.priority) || (dateOf(a) || '9').localeCompare(dateOf(b) || '9'))
    const board = ctx.url('work-orders.board')
    tiles.push(
      { title: __('İş emirlerim'), value: String(own.length), icon: 'ti ti-user-check', href: board },
      { title: __('Geciken bakım'), value: String(late), icon: 'ti ti-clock-exclamation', href: ctx.url('work-orders.index'), ...(late ? { color: 'rose' } : {}) },
      { title: __('Parça bekleyen'), value: String(waiting), icon: 'ti ti-package', href: board, ...(waiting ? { color: 'amber' } : {}) }
    )
    mine = own.slice(0, MY_ORDERS).map((o) => ({
      href: ctx.url('work-orders.show', { id: o.id }),
      number: o.number,
      subject: o.subject,
      equipment: names.get(o.equipmentId) ?? '',
      priority: WorkOrderPriorityOptions.find((x) => x.value === o.priority)?.label ?? '',
      status: WorkOrderMachine.states.find((s) => s.id === o.status)?.label ?? o.status,
      date: dmy(dateOf(o) || null),
      late: o.dueOn !== null && o.dueOn < today,
    }))
    links.push({ label: __('Bakım iş emirleri'), href: ctx.url('work-orders.index') }, { label: __('Bakım panosu'), href: board }, { label: __('Bakım takvimi'), href: ctx.url('work-orders.calendar') })
  }
  if (await ctx.can('maintenance.request.read')) {
    const open = (await ctx.queries.ask(ListRequests, {})).filter((r) => r.status === 'new').length
    tiles.push({ title: __('Bekleyen bildirim'), value: String(open), icon: 'ti ti-alert-triangle', href: ctx.url('requests.index'), ...(open ? { color: 'amber' } : {}) })
    links.push({ label: __('Arıza bildirimleri'), href: ctx.url('requests.index') })
  }
  if (await ctx.can('maintenance.plan.read')) links.push({ label: __('Bakım planları'), href: ctx.url('plans.index') })
  if (await ctx.can('maintenance.equipment.report')) links.push({ label: __('Ekipman performansı'), href: ctx.url('equipment-list.performance') })
  // atlas:tiles
  return respond.view('maintenance::workspace', {
    charts: (await ctx.can('maintenance.work-order.report')) ? ctx.url('work-orders.report-summary') : '',
    tiles,
    mine,
    stopped,
    report: (await ctx.can('maintenance.request.create')) ? ctx.url('requests.new') : '',
    sideLinks: links.length ? [{ title: __('Kayıtlar'), links }] : [],
  })
}
