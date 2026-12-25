/** Filo · Çalışma alanı: kayıt sayıları ve bağlantılar. Üreten: atlas module:new */
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ListAssignments, ListCardLines, ListCompliances, ListDrivers, ListFuelLogs, ListIncidents, ListOdometerLogs, ListServiceTypes, ListServices, ListVehicleModels, ListVehicles } from '../../../contracts/index.ts'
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
  if (await ctx.can('fleet.vehicle-model.read')) {
    const href = ctx.url('vehicle-models.index')
    const count = (await ctx.queries.ask(ListVehicleModels, {})).length
    tiles.push({ title: 'Araç markaları ve modelleri', value: String(count), icon: 'ti ti-category', href })
    links.push({ label: 'Araç markaları ve modelleri', href })
  }
  if (await ctx.can('fleet.service-type.read')) {
    const href = ctx.url('service-types.index')
    const count = (await ctx.queries.ask(ListServiceTypes, {})).length
    tiles.push({ title: 'Servis türleri', value: String(count), icon: 'ti ti-tag', href })
    links.push({ label: 'Servis türleri', href })
  }
  if (await ctx.can('fleet.driver.read')) {
    const href = ctx.url('drivers.index')
    const count = (await ctx.queries.ask(ListDrivers, {})).length
    tiles.push({ title: 'Sürücüler', value: String(count), icon: 'ti ti-steering-wheel', href })
    links.push({ label: 'Sürücüler', href })
  }
  if (await ctx.can('fleet.vehicle.read')) {
    const href = ctx.url('vehicles.index')
    const count = (await ctx.queries.ask(ListVehicles, {})).length
    tiles.push({ title: 'Araçlar', value: String(count), icon: 'ti ti-car', href })
    links.push({ label: 'Araçlar', href })
  }
  if (await ctx.can('fleet.assignment.read')) {
    const href = ctx.url('assignments.index')
    const count = (await ctx.queries.ask(ListAssignments, {})).length
    tiles.push({ title: 'Sürücü atamaları', value: String(count), icon: 'ti ti-user-check', href })
    links.push({ label: 'Sürücü atamaları', href })
  }
  if (await ctx.can('fleet.odometer-log.read')) {
    const href = ctx.url('odometer-logs.index')
    const count = (await ctx.queries.ask(ListOdometerLogs, {})).length
    tiles.push({ title: 'Km okumaları', value: String(count), icon: 'ti ti-gauge', href })
    links.push({ label: 'Km okumaları', href })
  }
  if (await ctx.can('fleet.fuel-log.read')) {
    const href = ctx.url('fuel-logs.index')
    const count = (await ctx.queries.ask(ListFuelLogs, {})).length
    tiles.push({ title: 'Yakıt kayıtları', value: String(count), icon: 'ti ti-gas-station', href })
    links.push({ label: 'Yakıt kayıtları', href })
  }
  if (await ctx.can('fleet.card-line.read')) {
    const href = ctx.url('card-lines.index')
    const count = (await ctx.queries.ask(ListCardLines, {})).length
    tiles.push({ title: 'Yakıt kartı ekstresi', value: String(count), icon: 'ti ti-credit-card', href })
    links.push({ label: 'Yakıt kartı ekstresi', href })
  }
  if (await ctx.can('fleet.compliance.read')) {
    const href = ctx.url('compliances.index')
    const count = (await ctx.queries.ask(ListCompliances, {})).length
    tiles.push({ title: 'Yasal takip', value: String(count), icon: 'ti ti-shield-check', href })
    links.push({ label: 'Yasal takip', href })
  }
  if (await ctx.can('fleet.service.read')) {
    const href = ctx.url('services.index')
    const count = (await ctx.queries.ask(ListServices, {})).length
    tiles.push({ title: 'Servisler', value: String(count), icon: 'ti ti-tool', href })
    links.push({ label: 'Servisler', href })
  }
  if (await ctx.can('fleet.incident.read')) {
    const href = ctx.url('incidents.index')
    const count = (await ctx.queries.ask(ListIncidents, {})).length
    tiles.push({ title: 'Hasar ve cezalar', value: String(count), icon: 'ti ti-car-crash', href })
    links.push({ label: 'Hasar ve cezalar', href })
  }
  // atlas:tiles
  return respond.view('fleet::workspace', {
    tiles,
    sideLinks: links.length ? [{ title: 'Kayıtlar', links }] : [],
  })
}
