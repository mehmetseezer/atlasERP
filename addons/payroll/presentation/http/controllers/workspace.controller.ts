/** Bordro · Çalışma alanı: sıradaki dönem, engeller, onay, bu ay giren ve çıkanlar, yenilenecek parametreler. */
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetPayrollOverview, PeriodMachine } from '../../../contracts/index.ts'
import { dmy } from '../form-errors.ts'
// atlas:imports

const LINKS: ReadonlyArray<readonly [string, string, string]> = [
  ['Bordro dönemleri', 'periods.index', 'payroll.period.read'],
  ['Puantajlar', 'timesheets.index', 'payroll.timesheet.read'],
  ['Değişken girişler', 'adjustments.index', 'payroll.adjustment.read'],
  ['Ücret tanımları', 'contracts.index', 'payroll.contract.read'],
  ['Avanslar', 'advances.index', 'payroll.advance.read'],
  ['İcralar', 'garnishments.index', 'payroll.garnishment.read'],
  ['Kıdem ve ihbar hesabı', 'terminations.index', 'payroll.termination.read'],
  ['Raporlar ve yasal listeler', 'reports.index', 'payroll.report.read'],
  ['Yasal parametreler', 'parameters.index', 'payroll.parameter.read'],
]
const ROWS = 10
const alarm = (n: number, color: string) => (n ? { color } : {})

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const o = await ctx.queries.ask(GetPayrollOverview, {})
  const status = PeriodMachine.states.find((s) => s.id === o.period?.status)?.label ?? ''
  const href = o.period ? ctx.url('periods.show', { id: o.period.id }) : ctx.url('periods.index')
  const tiles = [
    { title: o.period ? `${o.period.month} dönemi` : 'Açık dönem', value: status || 'Yok', icon: 'ti ti-calendar-dollar', href },
    ...(o.check ? [{ title: 'Hesaplamayı engelleyen', value: String(o.check.blockers.length), icon: 'ti ti-alert-octagon', href, ...alarm(o.check.blockers.length, 'rose') }] : []),
    { title: 'Onay bekleyen bordro', value: String(o.pendingApprovals), icon: 'ti ti-checklist', href, ...alarm(o.pendingApprovals, 'amber') },
    { title: 'Bu ay işe giren / çıkan', value: `${o.hired.length} / ${o.left.length}`, icon: 'ti ti-users', href: ctx.url('terminations.index') },
  ]
  const links: Array<{ label: string; href: string }> = []
  for (const [label, route, permission] of LINKS) if (await ctx.can(permission)) links.push({ label, href: ctx.url(route) })
  // atlas:tiles
  const texts = (title: string, items: readonly string[]) => (items.length ? [{ title, items: items.slice(0, ROWS), more: Math.max(items.length - ROWS, 0) }] : [])
  return respond.view('payroll::workspace', {
    tiles: (await ctx.can('payroll.period.read')) ? tiles : [],
    create: !o.period && (await ctx.can('payroll.period.create')) ? ctx.url('periods.new') : '',
    sections: [
      ...texts('Hesaplamayı engelleyenler', o.check?.blockers ?? []),
      ...texts('Süresi dolan yasal parametreler (gelecek ay geçerli değeri yok)', o.expiring),
      ...texts('Uyarılar', o.check?.warnings ?? []),
      ...texts('Bu ay işe girenler', o.hired.map((p) => `${p.name} · ${dmy(p.date)}`)),
      ...texts('Bu ay ayrılanlar', o.left.map((p) => `${p.name} · ${dmy(p.date)}`)),
    ],
    sideLinks: links.length ? [{ title: 'Kayıtlar', links }] : [],
  })
}
