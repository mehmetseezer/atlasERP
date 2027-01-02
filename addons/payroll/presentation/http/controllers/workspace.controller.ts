/** Bordro · Çalışma alanı: yapılacaklar ve ayın adımları (ADR-0085). */
import { __, dateText, translated } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetPayrollAgenda, PeriodMachine } from '../../../contracts/index.ts'
import { dmy, trMoney } from '../form-errors.ts'
// atlas:imports

type Link = readonly [label: string, route: string, permission: string]
const GROUPS: ReadonlyArray<readonly Link[]> = [
  translated([
    ['Bordro dönemleri', 'periods.index', 'payroll.period.read'],
    ['Değişken girişler', 'adjustments.index', 'payroll.adjustment.read'],
    ['Puantajlar', 'timesheets.index', 'payroll.timesheet.read'],
    ['Fark bordroları', 'retro-runs.index', 'payroll.retro-run.read'],
  ]),
  translated([
    ['Ücret tanımları', 'contracts.index', 'payroll.contract.read'],
    ['Sürekli ödeme ve kesintiler', 'recurring-items.index', 'payroll.recurring-item.read'],
    ['Avanslar', 'advances.index', 'payroll.advance.read'],
    ['İcralar', 'garnishments.index', 'payroll.garnishment.read'],
    ['Kıdem ve ihbar hesabı', 'terminations.index', 'payroll.termination.read'],
  ]),
  translated([
    ['Raporlar ve yasal listeler', 'reports.index', 'payroll.report.read'],
    ['Yasal parametreler', 'parameters.index', 'payroll.parameter.read'],
    ['Ödeme ve kesinti türleri', 'items.index', 'payroll.item.read'],
    ['Ayarlar', 'settings.show', 'payroll.settings.manage'],
    ['Ücret pusulalarım', 'my-slips.index', 'payroll.my-slip.read'],
  ]),
]
const ROWS = 10

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const see = await ctx.can('payroll.period.read')
  // Yalnızca kendi pusulasını görebilen çalışanın burada işi yoktur.
  if (!see && (await ctx.can('payroll.my-slip.read')) && !(await ctx.can('payroll.contract.read'))) return respond.redirect(ctx.url('my-slips.index'))
  const a = await ctx.queries.ask(GetPayrollAgenda, {})
  const p = a.period
  const href = p ? ctx.url('periods.show', { id: p.id }) : ctx.url('periods.index')
  const tiles = [
    { title: p ? __('{month} bordrosu', { month: dateText(p.month) }) : __('Bordro dönemi'), value: PeriodMachine.states.find((s) => s.id === p?.status)?.label ?? __('Yok'), icon: 'ti ti-calendar-dollar', href },
    ...(p?.netTotal ? [{ title: __('Ödenecek (TL)'), value: trMoney(p.netTotal), icon: 'ti ti-cash', href }] : []),
    ...(p?.costTotal ? [{ title: __('İşveren maliyeti (TL)'), value: trMoney(p.costTotal), icon: 'ti ti-building', href }] : []),
    ...(p?.employeeCount ? [{ title: __('Personel'), value: String(p.employeeCount), icon: 'ti ti-users', href }] : []),
  ]
  const links: Array<{ label: string; href: string }> = []
  const groups: Array<{ title: string; links: Array<{ label: string; href: string }> }> = []
  for (const [i, g] of GROUPS.entries()) {
    const own: Array<{ label: string; href: string }> = []
    for (const [label, route, permission] of g) if (await ctx.can(permission)) own.push({ label, href: ctx.url(route) })
    if (own.length) groups.push({ title: [__('Ay'), __('Personel'), __('Rapor ve kurulum')][i]!, links: own })
  }
  // atlas:tiles
  if (links.length) groups.push({ title: __('Kayıtlar'), links })
  const texts = (title: string, items: readonly string[]) => (items.length ? [{ title, items: items.slice(0, ROWS), more: Math.max(items.length - ROWS, 0) }] : [])
  return respond.view('payroll::workspace', {
    tiles: see ? tiles : [],
    todos: a.todos,
    journey: a.steps,
    stepsTitle: p ? __('{month} adımları', { month: dateText(p.month) }) : '',
    sections: [
      ...texts(__('Hesaplamayı engelleyenler'), a.blockers),
      ...texts(__('Uyarılar'), a.warnings),
      ...texts(__('Bu ay işe girenler'), a.hired.map((x) => `${x.name} · ${dmy(x.date)}`)),
      ...texts(__('Bu ay ayrılanlar'), a.left.map((x) => `${x.name} · ${dmy(x.date)}`)),
    ],
    actions: {
      create: a.nextMonth && (await ctx.can('payroll.period.create')) ? `${ctx.url('periods.new')}?month=${a.nextMonth}` : '',
      calculator: (await ctx.can('payroll.contract.read')) ? ctx.url('calculator.show') : '',
    },
    groups,
  })
}
