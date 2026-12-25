/** Bakım · Çalışma alanı: kayıt sayıları ve bağlantılar. Üreten: atlas module:new */
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ListChecklists, ListEquipmentList, ListEquipmentTypes, ListFailureCodes, ListMeterReadings, ListMeters, ListPlans, ListRequests, ListTeams, ListWorkOrders } from '../../../contracts/index.ts'
// atlas:imports

interface Tile {
  title: string
  value: string
  icon: string
  href: string
}

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const tiles: Tile[] = []
  const links: Array<{ label: string; href: string }> = []
  if (await ctx.can('maintenance.equipment-type.read')) {
    const href = ctx.url('equipment-types.index')
    const count = (await ctx.queries.ask(ListEquipmentTypes, {})).length
    tiles.push({ title: 'Ekipman türleri', value: String(count), icon: 'ti ti-category', href })
    links.push({ label: 'Ekipman türleri', href })
  }
  if (await ctx.can('maintenance.failure-code.read')) {
    const href = ctx.url('failure-codes.index')
    const count = (await ctx.queries.ask(ListFailureCodes, {})).length
    tiles.push({ title: 'Arıza kodları', value: String(count), icon: 'ti ti-tag', href })
    links.push({ label: 'Arıza kodları', href })
  }
  if (await ctx.can('maintenance.team.read')) {
    const href = ctx.url('teams.index')
    const count = (await ctx.queries.ask(ListTeams, {})).length
    tiles.push({ title: 'Bakım ekipleri', value: String(count), icon: 'ti ti-users', href })
    links.push({ label: 'Bakım ekipleri', href })
  }
  if (await ctx.can('maintenance.checklist.read')) {
    const href = ctx.url('checklists.index')
    const count = (await ctx.queries.ask(ListChecklists, {})).length
    tiles.push({ title: 'Kontrol listeleri', value: String(count), icon: 'ti ti-checklist', href })
    links.push({ label: 'Kontrol listeleri', href })
  }
  if (await ctx.can('maintenance.equipment.read')) {
    const href = ctx.url('equipment-list.index')
    const count = (await ctx.queries.ask(ListEquipmentList, {})).length
    tiles.push({ title: 'Ekipmanlar', value: String(count), icon: 'ti ti-tool', href })
    links.push({ label: 'Ekipmanlar', href })
  }
  if (await ctx.can('maintenance.meter.read')) {
    const href = ctx.url('meters.index')
    const count = (await ctx.queries.ask(ListMeters, {})).length
    tiles.push({ title: 'Sayaçlar', value: String(count), icon: 'ti ti-gauge', href })
    links.push({ label: 'Sayaçlar', href })
  }
  if (await ctx.can('maintenance.meter-reading.read')) {
    const href = ctx.url('meter-readings.index')
    const count = (await ctx.queries.ask(ListMeterReadings, {})).length
    tiles.push({ title: 'Sayaç okumaları', value: String(count), icon: 'ti ti-history', href })
    links.push({ label: 'Sayaç okumaları', href })
  }
  if (await ctx.can('maintenance.plan.read')) {
    const href = ctx.url('plans.index')
    const count = (await ctx.queries.ask(ListPlans, {})).length
    tiles.push({ title: 'Bakım planları', value: String(count), icon: 'ti ti-calendar-time', href })
    links.push({ label: 'Bakım planları', href })
  }
  if (await ctx.can('maintenance.work-order.read')) {
    const href = ctx.url('work-orders.index')
    const count = (await ctx.queries.ask(ListWorkOrders, {})).length
    tiles.push({ title: 'Bakım iş emirleri', value: String(count), icon: 'ti ti-clipboard-check', href })
    links.push({ label: 'Bakım iş emirleri', href })
  }
  if (await ctx.can('maintenance.request.read')) {
    const href = ctx.url('requests.index')
    const count = (await ctx.queries.ask(ListRequests, {})).length
    tiles.push({ title: 'Arıza bildirimleri', value: String(count), icon: 'ti ti-alert-triangle', href })
    links.push({ label: 'Arıza bildirimleri', href })
  }
  // atlas:tiles
  return respond.view('maintenance::workspace', {
    tiles,
    sideLinks: links.length ? [{ title: 'Kayıtlar', links }] : [],
  })
}
