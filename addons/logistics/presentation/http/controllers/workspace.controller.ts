/** Nakliye · Çalışma alanı: araç bekleyen ve geciken işler, yoldaki seferler, faturalanacaklar ve süresi yaklaşan belgeler. */
import { __, amountText, dateText, numberLocale, translated } from '@atlas/kernel'
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetLogisticsOverview, type OverviewRowDto } from '../../../contracts/index.ts'
// atlas:imports

interface Tile {
  title: string
  value: string
  icon: string
  href: string
  color?: string
}
const int = (n: number) => n.toLocaleString(numberLocale())
const MAX_ROWS = 20

const LINKS = translated([
  ['order', 'orders.index', 'Taşıma işleri'],
  ['order', 'orders.board', 'Taşıma işleri panosu'],
  ['order', 'orders.invoicing', 'Faturalanacak işler'],
  ['schedule', 'schedules.index', 'Düzenli işler'],
  ['rate', 'rates.index', 'Hat fiyatları'],
  ['trip', 'trips.index', 'Seferler'],
  ['offer', 'offers.index', 'Nakliyeci teklifleri'],
  ['carrier', 'carriers.index', 'Nakliyeciler'],
  ['carrier', 'carriers.scorecard', 'Nakliyeci karnesi'],
  ['carrier-vehicle', 'carrier-vehicles.index', 'Dış araçlar'],
  ['carrier-driver', 'carrier-drivers.index', 'Dış şoförler'],
  ['claim', 'claims.index', 'Hasar ve eksik mal'],
  ['document', 'documents.index', 'Belgeler'],
  ['document', 'documents.calendar', 'Belge takvimi'],
] as const)

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [data, allowed, canCreate, canReport] = await Promise.all([
    ctx.queries.ask(GetLogisticsOverview, {}),
    Promise.all(LINKS.map(([entity, route]) => ctx.can(route === 'orders.invoicing' ? 'logistics.order.invoice' : `logistics.${entity}.read`))),
    ctx.can('logistics.order.create'),
    ctx.can('logistics.trip.report'),
  ])
  const today = localDate(new Date())
  const links: Array<{ label: string; href: string }> = LINKS.flatMap(([, route, label], i) => (allowed[i] ? [{ label, href: ctx.url(route) }] : []))
  const [orders, trips, documents] = [ctx.url('orders.index'), ctx.url('trips.index'), ctx.url('documents.index')]
  const expired = (data.documents ?? []).filter((d) => d.date! < today).length
  const tiles: Tile[] = [
    ...(data.waiting ? [{ title: __('Araç bekleyen iş'), value: int(data.waiting.length), icon: 'ti ti-package-export', href: ctx.url('orders.board'), ...(data.waiting.length ? { color: 'amber' } : {}) }] : []),
    ...(data.late ? [{ title: __('Geciken iş'), value: int(data.late.length), icon: 'ti ti-clock-exclamation', href: orders, ...(data.late.length ? { color: 'rose' } : {}) }] : []),
    ...(data.onRoad ? [{ title: __('Yoldaki sefer'), value: int(data.onRoad.length), icon: 'ti ti-truck-delivery', href: trips }] : []),
    ...(data.documents ? [{ title: __('Süresi dolan belge'), value: int(expired), icon: 'ti ti-file-certificate', href: documents, ...(expired ? { color: 'rose' } : {}) }] : []),
    ...(data.profitThisMonth !== null ? [{ title: __('Bu ay kâr (TL)'), value: amountText(data.profitThisMonth), icon: 'ti ti-chart-bar', href: canReport ? ctx.url('trips.report-profit') : trips }] : []),
  ]
  const section = (title: string, dateLabel: string, rows: readonly OverviewRowDto[] | null, route: string, deadline = true) => ({
    title,
    dateLabel,
    more: rows && rows.length > MAX_ROWS ? __('{count} kayıt daha var', { count: int(rows.length - MAX_ROWS) }) : '',
    rows: (rows ?? []).slice(0, MAX_ROWS).map((r) => ({ href: ctx.url(route, { id: r.id }), title: r.title, detail: r.detail, date: r.date ? dateText(r.date) : '', late: deadline && !!r.date && r.date < today })),
  })
  // atlas:tiles
  return respond.view('logistics::workspace', {
    tiles,
    createUrl: canCreate ? ctx.url('orders.new') : '',
    sections: [
      section(__('Araç bekleyen işler'), __('Yükleme'), data.waiting, allowedAssign(await ctx.can('logistics.order.plan'))),
      section(__('Geciken işler'), __('Gün'), (data.late ?? []).filter((r) => !data.waiting?.some((w) => w.id === r.id)), 'orders.show'),
      section(__('Yoldaki seferler'), __('Tahmini bitiş'), data.onRoad, 'trips.show'),
      section(__('Süresi yaklaşan ve dolan belgeler'), __('Bitiş'), data.documents, 'documents.show'),
      section(__('Sorunlu teslimler'), __('Gün'), data.problems, 'orders.show', false),
      section(__('U-ETDS bildirimi bekleyen seferler'), __('Çıkış'), data.uetds, 'trips.show'),
      section(__('Açık hasar kayıtları'), __('Öğrenildi'), data.claims, 'claims.show', false),
      section(__('İmzalı irsaliyesi bekleyen işler'), __('Teslim'), data.missingPod, 'orders.show', false),
      section(__('Müşteriye faturalanacak işler'), __('Teslim'), data.toInvoice, 'orders.show', false),
      section(__('Nakliyeci faturası bekleyen seferler'), __('Gün'), data.toBill, 'trips.show', false),
    ].filter((s) => s.rows.length),
    sideLinks: links.length ? [{ title: __('Kayıtlar'), links }] : [],
  })
}

const allowedAssign = (can: boolean) => (can ? 'orders.assign' : 'orders.show')
