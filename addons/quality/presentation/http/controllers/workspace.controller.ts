/** Kalite · Çalışma alanı: bekleyen muayene, karantinadaki mal, açık uygunsuzluk, terminli DÖF işi ve red oranı. */
import { AuthorizationError, __, decimalText } from '@atlas/kernel'
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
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

interface Tile {
  title: string
  value: string
  icon: string
  href: string
  color?: string
}
/** `late`: son hücre (termin) kırmızı gösterilir */
interface Row {
  href: string
  cells: string[]
  late?: boolean
}
interface Section {
  title: string
  heads: Array<{ text: string; num?: boolean }>
  rows: Row[]
  more: { text: string; href: string } | null
}
const ROWS = 10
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
  const tiles: Tile[] = []
  const sections: Section[] = []
  const links: Array<{ label: string; href: string }> = []
  const add = (title: string, heads: Section['heads'], rows: Row[], href: string) => {
    if (rows.length) sections.push({ title, heads, rows: rows.slice(0, ROWS), more: rows.length > ROWS ? { text: __('Tümünü gör ({count})', { count: rows.length }), href } : null })
  }
  const goodsOf = canInspect || canNcr ? await goodsNames(ctx) : () => ''
  const inspections: readonly InspectionDto[] = canInspect ? await ctx.queries.ask(ListInspections, {}) : []
  const ncrs: readonly NcrDto[] = canNcr ? await ctx.queries.ask(ListNcrs, {}) : []
  const waiting = inspections.filter((i) => i.status === 'pending' || i.status === 'in_progress').sort((a, b) => a.createdAt.localeCompare(b.createdAt))
  const openNcrs = ncrs.filter((n) => n.status !== 'closed')

  if (canInspect) {
    const href = `${ctx.url('inspections.index')}?open=1`
    tiles.push({ title: __('Bekleyen muayene'), value: String(waiting.length), icon: 'ti ti-zoom-check', href, ...alarm(waiting.length, 'amber') })
    links.push({ label: __('Muayeneler'), href: ctx.url('inspections.index') })
    add(
      __('Bekleyen muayeneler'),
      [{ text: __('Muayene') }, { text: __('Ürün') }, { text: __('Lot') }, { text: __('Miktar'), num: true }, { text: __('Belge') }, { text: __('Durum') }],
      waiting.map((i) => ({ href: ctx.url('inspections.show', { id: i.id }), cells: [i.number, goodsOf(i.variantId), i.lotNo, qty(i.qtyReceived), i.sourceNo, label(InspectionMachine.states, i.status)] })),
      href
    )
  }
  if (canInspect || canNcr) {
    // Reddedilen mal uygunsuzluğa geçer; muayene yalnızca karar beklerken sayılır.
    const held = [
      ...waiting.filter((i) => i.held).map((i) => ({ href: ctx.url('inspections.show', { id: i.id }), cells: [i.number, goodsOf(i.variantId), i.lotNo, qty(i.qtyReceived), __('Muayene bekliyor')] })),
      ...openNcrs.filter((n) => n.held).map((n) => ({ href: ctx.url('ncrs.show', { id: n.id }), cells: [n.number, goodsOf(n.variantId), n.lotNo, qty(n.qty), label(NcrMachine.states, n.status)] })),
    ]
    add(__('Karantinadaki mal'), [{ text: __('Kayıt') }, { text: __('Ürün') }, { text: __('Lot') }, { text: __('Miktar'), num: true }, { text: __('Durum') }], held, ctx.url(canNcr ? 'ncrs.index' : 'inspections.index'))
  }
  if (canNcr) {
    const href = `${ctx.url('ncrs.index')}?open=1`
    tiles.push({ title: __('Açık uygunsuzluk'), value: String(openNcrs.length), icon: 'ti ti-alert-octagon', href, ...alarm(openNcrs.length, 'rose') })
    links.push({ label: __('Uygunsuzluklar'), href: ctx.url('ncrs.index') })
  }
  if (canCapa) {
    const href = `${ctx.url('capas.index')}?open=1`
    tiles.push({ title: __('Açık DÖF'), value: String((await ctx.queries.ask(ListCapas, {})).filter((c) => c.status !== 'closed').length), icon: 'ti ti-refresh-alert', href })
    links.push({ label: __('DÖF kayıtları'), href: ctx.url('capas.index') }, { label: __('DÖF panosu'), href: ctx.url('capas.board') })
  }
  if (canAction) {
    const href = `${ctx.url('capa-actions.index')}?open=1`
    const open = (await ctx.queries.ask(ListCapaActions, {})).filter((a) => a.status === 'open').sort((a, b) => a.dueOn.localeCompare(b.dueOn))
    const late = open.filter((a) => a.dueOn < today).length
    tiles.push({ title: __('Geciken DÖF aksiyonu'), value: String(late), icon: 'ti ti-clock-exclamation', href, ...alarm(late, 'rose') })
    add(__('Açık DÖF aksiyonları'), [{ text: __('Aksiyon') }, { text: __('Termin') }], open.map((a) => ({ href: ctx.url('capa-actions.show', { id: a.id }), cells: [a.subject, dmy(a.dueOn)], late: a.dueOn < today })), href)
  }
  if (canReport) {
    const href = ctx.url('inspections.suppliers')
    const scores = (await ctx.queries.ask(RunSupplierQuality, { from: shift(today, -SCORE_DAYS), to: today })).filter((s) => s.ppm > 0)
    const nameOf = scores.length ? await supplierNames(ctx) : () => ''
    add(
      __('Tedarikçi red oranları (son {SCORE_DAYS} gün)', { SCORE_DAYS }),
      [{ text: __('Tedarikçi') }, { text: __('Muayene'), num: true }, { text: __('Red oranı'), num: true }],
      scores.map((s) => ({ href, cells: [nameOf(s.supplierId), String(s.inspections), `%${decimalText(s.rejectRate)}`] })),
      href
    )
    links.push({ label: __('Tedarikçi kalitesi'), href })
  }
  if (canInstrument) {
    const href = ctx.url('instruments.index')
    const limit = shift(today, CALIBRATION_DAYS)
    const due = (await ctx.queries.ask(ListInstruments, {}))
      .filter((i) => i.active && (i.nextDueOn === null || i.nextDueOn <= limit))
      .sort((a, b) => (a.nextDueOn ?? '').localeCompare(b.nextDueOn ?? ''))
    add(
      __('Kalibrasyonu yaklaşan ölçüm aletleri'),
      [{ text: __('Ölçüm aleti') }, { text: __('Kalibrasyon') }],
      due.map((i) => ({ href: ctx.url('instruments.show', { id: i.id }), cells: [`${i.code} · ${i.name}`, dmy(i.nextDueOn) || __('Kalibrasyon kaydı yok')], late: i.nextDueOn !== null && i.nextDueOn < today })),
      href
    )
    links.push({ label: __('Ölçüm aletleri'), href })
  }
  if (canPlan) links.push({ label: __('Kontrol planları'), href: ctx.url('plans.index') })
  // atlas:tiles
  return respond.view('quality::workspace', {
    charts: (await ctx.can('quality.ncr.report')) ? ctx.url('ncrs.report-summary') : '',
    tiles,
    sections,
    create: (await ctx.can('quality.ncr.create')) ? ctx.url('ncrs.new') : '',
    sideLinks: links.length ? [{ title: __('Kayıtlar'), links }] : [],
  })
}
