/** Kalite · Çalışma alanı: bekleyen muayene, karantinadaki mal, açık uygunsuzluk, terminli DÖF işi ve red oranı. */
import { AuthorizationError } from '@atlas/kernel'
import {
  localDate,
  respond,
  workspaceList,
  type HttpRequestContext,
  type HttpResponse,
  type WorkspaceList,
  type WorkspaceTile,
} from '@atlas/sdk'
import {
  InspectionMachine,
  ListCapaActions,
  ListCapas,
  ListInspectionLinkChoices,
  ListInspections,
  ListInstruments,
  ListNcrs,
  NcrMachine,
  RunSupplierQuality,
  type InspectionDto,
  type NcrDto,
} from '../../../contracts/index.ts'
import { dmy, qty } from '../outside.ts'
import { supplierNames } from './supplier-quality.controller.ts'
// atlas:imports

interface Row {
  href: string
  cells: string[]
  /** Son hücre (termin) kırmızı gösterilir */
  late?: boolean
}
const DAY = 86_400_000
const SCORE_DAYS = 90
const CALIBRATION_DAYS = 30

const label = (states: ReadonlyArray<{ readonly id: string; readonly label: string }>, id: string) => states.find((s) => s.id === id)?.label ?? id
const shift = (iso: string, days: number) => new Date(Date.parse(iso) + days * DAY).toISOString().slice(0, 10)
const alarm = (n: number, color: string) => (n ? { color } : {})

/** Ürünleri görme izni olmayan kullanıcıda ürün adı boş kalır. */
async function goodsNames(ctx: HttpRequestContext): Promise<(id: string | null) => string> {
  try {
    const names = new Map((await ctx.queries.ask(ListInspectionLinkChoices, { source: 'productVariant' })).map((o) => [o.value, o.label]))
    return (id) => (id && names.get(id)) || ''
  } catch (error) {
    if (error instanceof AuthorizationError) return () => ''
    throw error
  }
}

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [canInspect, canNcr, canCapa, canAction, canInstrument, canReport, canPlan] = await Promise.all(
    ['inspection.read', 'ncr.read', 'capa.read', 'capa-action.read', 'instrument.read', 'inspection.report', 'plan.read'].map((p) => ctx.can(`quality.${p}`))
  )
  const today = localDate(new Date())
  const tiles: WorkspaceTile[] = []
  const lists: WorkspaceList[] = []
  const links: Array<{ label: string; href: string }> = []
  const add = (id: string, title: string, heads: readonly string[], rows: Row[], more: string, empty: string) =>
    lists.push(
      workspaceList(id, title, heads, rows, (r) => ({ href: r.href, cells: r.late ? [...r.cells.slice(0, -1), { text: `${r.cells.at(-1)} gecikti`, badge: 'danger' }] : r.cells }), { more, empty })
    )
  const goodsOf = canInspect || canNcr ? await goodsNames(ctx) : () => ''
  const inspections: readonly InspectionDto[] = canInspect ? await ctx.queries.ask(ListInspections, {}) : []
  const ncrs: readonly NcrDto[] = canNcr ? await ctx.queries.ask(ListNcrs, {}) : []
  const waiting = inspections.filter((i) => i.status === 'pending' || i.status === 'in_progress').sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const openNcrs = ncrs.filter((n) => n.status !== 'closed')

  if (canInspect) {
    const href = `${ctx.url('inspections.index')}?open=1`
    tiles.push({ title: 'Bekleyen muayene', value: String(waiting.length), icon: 'ti ti-zoom-check', href: '#waiting', ...alarm(waiting.length, 'amber') })
    links.push({ label: 'Muayeneler', href: ctx.url('inspections.index') })
    add(
      'waiting',
      'Bekleyen muayeneler',
      ['Muayene', 'Ürün', 'Lot', '#Miktar', 'Belge', 'Durum'],
      waiting.map((i) => ({ href: ctx.url('inspections.show', { id: i.id }), cells: [i.number, goodsOf(i.variantId), i.lotNo, qty(i.qtyReceived), i.sourceNo, label(InspectionMachine.states, i.status)] })),
      href,
      'Bekleyen muayene yok.'
    )
  }
  if (canInspect || canNcr) {
    // Reddedilen mal uygunsuzluğa geçer; muayene yalnızca karar beklerken sayılır.
    const held = [
      ...waiting.filter((i) => i.held).map((i) => ({ href: ctx.url('inspections.show', { id: i.id }), cells: [i.number, goodsOf(i.variantId), i.lotNo, qty(i.qtyReceived), 'Muayene bekliyor'] })),
      ...openNcrs.filter((n) => n.held).map((n) => ({ href: ctx.url('ncrs.show', { id: n.id }), cells: [n.number, goodsOf(n.variantId), n.lotNo, qty(n.qty), label(NcrMachine.states, n.status)] })),
    ]
    add('held', 'Karantinadaki mal', ['Kayıt', 'Ürün', 'Lot', '#Miktar', 'Durum'], held, ctx.url(canNcr ? 'ncrs.index' : 'inspections.index'), 'Karantinada mal yok.')
  }
  if (canNcr) {
    const href = `${ctx.url('ncrs.index')}?open=1`
    tiles.push({ title: 'Açık uygunsuzluk', value: String(openNcrs.length), icon: 'ti ti-alert-octagon', href, ...alarm(openNcrs.length, 'rose') })
    links.push({ label: 'Uygunsuzluklar', href: ctx.url('ncrs.index') })
  }
  if (canCapa) {
    const href = `${ctx.url('capas.index')}?open=1`
    tiles.push({ title: 'Açık DÖF', value: String((await ctx.queries.ask(ListCapas, {})).filter((c) => c.status !== 'closed').length), icon: 'ti ti-refresh-alert', href })
    links.push({ label: 'DÖF kayıtları', href: ctx.url('capas.index') }, { label: 'DÖF panosu', href: ctx.url('capas.board') })
  }
  if (canAction) {
    const href = `${ctx.url('capa-actions.index')}?open=1`
    const open = (await ctx.queries.ask(ListCapaActions, {})).filter((a) => a.status === 'open').sort((a, b) => a.dueOn.localeCompare(b.dueOn))
    const late = open.filter((a) => a.dueOn < today).length
    tiles.push({ title: 'Geciken DÖF aksiyonu', value: String(late), icon: 'ti ti-clock-exclamation', href: '#actions', ...alarm(late, 'rose') })
    add('actions', 'Açık DÖF aksiyonları', ['Aksiyon', 'Termin'], open.map((a) => ({ href: ctx.url('capa-actions.show', { id: a.id }), cells: [a.subject, dmy(a.dueOn)], late: a.dueOn < today })), href, 'Açık DÖF aksiyonu yok.')
  }
  if (canReport) {
    const href = ctx.url('inspections.suppliers')
    const scores = (await ctx.queries.ask(RunSupplierQuality, { from: shift(today, -SCORE_DAYS), to: today })).filter((s) => s.ppm > 0)
    const nameOf = scores.length ? await supplierNames(ctx) : () => ''
    add(
      'suppliers',
      `Tedarikçi red oranları (son ${SCORE_DAYS} gün)`,
      ['Tedarikçi', '#Muayene', '#Red oranı'],
      scores.map((s) => ({ href, cells: [nameOf(s.supplierId), String(s.inspections), `%${s.rejectRate.replace('.', ',')}`] })),
      href,
      'Bu dönemde reddedilen mal yok.'
    )
    links.push({ label: 'Tedarikçi kalitesi', href })
  }
  if (canInstrument) {
    const href = ctx.url('instruments.index')
    const limit = shift(today, CALIBRATION_DAYS)
    const due = (await ctx.queries.ask(ListInstruments, {}))
      .filter((i) => i.active && (i.nextDueOn === null || i.nextDueOn <= limit))
      .sort((a, b) => (a.nextDueOn ?? '').localeCompare(b.nextDueOn ?? ''))
    add(
      'calibration',
      'Kalibrasyonu yaklaşan aletler',
      ['Ölçüm aleti', 'Kalibrasyon'],
      due.map((i) => ({ href: ctx.url('instruments.show', { id: i.id }), cells: [`${i.code} · ${i.name}`, dmy(i.nextDueOn) || 'Kalibrasyon kaydı yok'], late: i.nextDueOn !== null && i.nextDueOn < today })),
      href,
      `${CALIBRATION_DAYS} gün içinde kalibrasyonu gelen alet yok.`
    )
    links.push({ label: 'Ölçüm aletleri', href })
  }
  if (canPlan) links.push({ label: 'Kontrol planları', href: ctx.url('plans.index') })
  // atlas:tiles
  return respond.view('quality::workspace', {
    workspace: {
      title: 'Kalite',
      groups: [
        {
          caption: 'Kayıt',
          items: (await ctx.can('quality.ncr.create')) ? [{ text: 'Uygunsuzluk bildir', icon: 'ti ti-alert-octagon', variant: 'primary', href: ctx.url('ncrs.new') }] : [],
        },
      ],
      tiles,
      lists,
      charts: (await ctx.can('quality.ncr.report')) ? ctx.url('ncrs.report-summary') : [],
      links: links.length ? [{ title: 'Kayıtlar', links }] : [],
    },
  })
}
