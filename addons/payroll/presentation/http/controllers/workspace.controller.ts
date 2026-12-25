/** Bordro · Çalışma alanı: kayıt sayıları ve bağlantılar. Üreten: atlas module:new */
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ListAdjustments, ListAdvances, ListContracts, ListGarnishments, ListIncentives, ListItems, ListParameters, ListPeriods, ListTerminations, ListTimesheets } from '../../../contracts/index.ts'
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
  if (await ctx.can('payroll.parameter.read')) {
    const href = ctx.url('parameters.index')
    const count = (await ctx.queries.ask(ListParameters, {})).length
    tiles.push({ title: 'Yasal parametreler', value: String(count), icon: 'ti ti-scale', href })
    links.push({ label: 'Yasal parametreler', href })
  }
  if (await ctx.can('payroll.item.read')) {
    const href = ctx.url('items.index')
    const count = (await ctx.queries.ask(ListItems, {})).length
    tiles.push({ title: 'Ödeme ve kesinti türleri', value: String(count), icon: 'ti ti-list-details', href })
    links.push({ label: 'Ödeme ve kesinti türleri', href })
  }
  if (await ctx.can('payroll.incentive.read')) {
    const href = ctx.url('incentives.index')
    const count = (await ctx.queries.ask(ListIncentives, {})).length
    tiles.push({ title: 'SGK teşvikleri', value: String(count), icon: 'ti ti-discount-check', href })
    links.push({ label: 'SGK teşvikleri', href })
  }
  if (await ctx.can('payroll.contract.read')) {
    const href = ctx.url('contracts.index')
    const count = (await ctx.queries.ask(ListContracts, {})).length
    tiles.push({ title: 'Ücret tanımları', value: String(count), icon: 'ti ti-coin', href })
    links.push({ label: 'Ücret tanımları', href })
  }
  if (await ctx.can('payroll.period.read')) {
    const href = ctx.url('periods.index')
    const count = (await ctx.queries.ask(ListPeriods, {})).length
    tiles.push({ title: 'Bordro dönemleri', value: String(count), icon: 'ti ti-calendar-dollar', href })
    links.push({ label: 'Bordro dönemleri', href })
  }
  if (await ctx.can('payroll.timesheet.read')) {
    const href = ctx.url('timesheets.index')
    const count = (await ctx.queries.ask(ListTimesheets, {})).length
    tiles.push({ title: 'Puantajlar', value: String(count), icon: 'ti ti-clock-check', href })
    links.push({ label: 'Puantajlar', href })
  }
  if (await ctx.can('payroll.adjustment.read')) {
    const href = ctx.url('adjustments.index')
    const count = (await ctx.queries.ask(ListAdjustments, {})).length
    tiles.push({ title: 'Değişken girişler', value: String(count), icon: 'ti ti-plus-minus', href })
    links.push({ label: 'Değişken girişler', href })
  }
  if (await ctx.can('payroll.advance.read')) {
    const href = ctx.url('advances.index')
    const count = (await ctx.queries.ask(ListAdvances, {})).length
    tiles.push({ title: 'Avanslar', value: String(count), icon: 'ti ti-cash', href })
    links.push({ label: 'Avanslar', href })
  }
  if (await ctx.can('payroll.garnishment.read')) {
    const href = ctx.url('garnishments.index')
    const count = (await ctx.queries.ask(ListGarnishments, {})).length
    tiles.push({ title: 'İcralar', value: String(count), icon: 'ti ti-gavel', href })
    links.push({ label: 'İcralar', href })
  }
  if (await ctx.can('payroll.termination.read')) {
    const href = ctx.url('terminations.index')
    const count = (await ctx.queries.ask(ListTerminations, {})).length
    tiles.push({ title: 'Kıdem ve ihbar hesabı', value: String(count), icon: 'ti ti-door-exit', href })
    links.push({ label: 'Kıdem ve ihbar hesabı', href })
  }
  // atlas:tiles
  return respond.view('payroll::workspace', {
    tiles,
    sideLinks: links.length ? [{ title: 'Kayıtlar', links }] : [],
  })
}
