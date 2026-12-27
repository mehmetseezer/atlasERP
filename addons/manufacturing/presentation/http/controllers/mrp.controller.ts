/** Üretim · İhtiyaç planlaması: çalıştırma, sonucu ve ürünün ihtiyaç profili. */
import { __, translated, currentLocale } from '@atlas/kernel'
import { pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetMrpProfile, GetMrpRun, ListMrpItems, PageMrpRuns, RunMrp, type MrpRunDto, type MrpWarningKind } from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import { demandView, dmy, mrpNames, num, profileHref, supplyView } from '../mrp-view.ts'

const TRIGGERS = translated({ manual: 'Elle', nightly: 'Gece' } as const)
const WARNINGS: Readonly<Record<MrpWarningKind, { text: string; variant: string; advice: string }>> = translated({
  late: { text: 'Sipariş gecikiyor', variant: 'danger', advice: 'Malzeme ya da üretim istenen tarihe yetişmiyor' },
  overdue: { text: 'Tarihi geçmiş belge', variant: 'warning', advice: 'Belge kapanmadı; tarihini güncelleyin ya da kapatın' },
  manual: { text: 'Elle planlanır', variant: 'info', advice: 'Planlama kuralı öneri üretmiyor; ihtiyacı siz karşılayın' },
  no_bom: { text: 'Reçetesi yok', variant: 'danger', advice: 'Üretilecek ürünün kullanımda reçetesi yok' },
  not_purchasable: { text: 'Satın alınamaz', variant: 'danger', advice: 'Ürün satın alınabilir değil ve reçetesi yok' },
})
const CHART_DAYS = 14

const runAt = (r: MrpRunDto) => new Date(r.runAt).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' })
const totals = (ctx: HttpRequestContext, r: MrpRunDto) => {
  const tab = (id: string) => (r.status === 'current' ? { href: `${ctx.url('mrp-suggestions.index')}?tab=${id}` } : {})
  return [
    { title: __('Üretim önerisi'), value: String(r.produceCount), icon: 'ti ti-clipboard-check', ...tab('produce') },
    { title: __('Satın alma önerisi'), value: String(r.buyCount), icon: 'ti ti-shopping-cart', ...tab('buy') },
    { title: __('Açık belge değişikliği'), value: String(r.actionCount), icon: 'ti ti-arrows-exchange', ...tab('actions') },
    { title: __('Geciken sipariş'), value: String(r.lateCount), icon: 'ti ti-clock', ...(r.lateCount ? { color: 'danger' } : {}) },
  ]
}

async function list(ctx: HttpRequestContext, failure: FormFailure | null, status?: number): Promise<HttpResponse> {
  const fields = [{ value: 'number', label: __('Numara') }]
  const grid = pageRequest(ctx.query, fields)
  const [page, last, canRun] = await Promise.all([ctx.queries.ask(PageMrpRuns, { grid }), ctx.queries.ask(GetMrpRun, {}), ctx.can('manufacturing.mrp.run')])
  return respond.view(
    'manufacturing::mrp/runs',
    {
      canRun,
      failure,
      last: last ? { number: last.number, at: runAt(last), tiles: totals(ctx, last) } : null,
      ...pageGrid(grid, page, fields, (r) => ({
        href: ctx.url('mrp-runs.show', { id: r.id }),
        current: r.status === 'current',
        cells: [r.number, runAt(r), TRIGGERS[r.trigger], num(r.itemCount), num(r.produceCount), num(r.buyCount), num(r.actionCount), num(r.lateCount), num(r.warningCount)],
      })),
      links: { run: ctx.url('mrp-runs.run'), suggestions: ctx.url('mrp-suggestions.index') },
    },
    status
  )
}
export const index = (ctx: HttpRequestContext) => list(ctx, null)

export async function run(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    const { id } = await ctx.commands.dispatch(RunMrp, {})
    return respond.redirect(`${ctx.url('mrp-runs.show', { id })}?saved=1`)
  } catch (error) {
    return list(ctx, formFailure(error), 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [found, names] = await Promise.all([ctx.queries.ask(GetMrpRun, { id: ctx.params.id! }), mrpNames(ctx)])
  const r = found!
  return respond.view('manufacturing::mrp/run', {
    title: r.number,
    current: r.status === 'current',
    saved: ctx.query.saved === '1' ? __('Planlama tamamlandı.') : null,
    tiles: totals(ctx, r),
    info: [
      { label: __('Çalıştırma'), value: `${runAt(r)}, ${TRIGGERS[r.trigger].toLocaleLowerCase(currentLocale())}` },
      { label: __('Planlama ufku'), value: __('{horizonDays} gün', { horizonDays: r.horizonDays }) },
      { label: __('Dondurulan günler'), value: r.freezeDays ? __('{freezeDays} gün', { freezeDays: r.freezeDays }) : __('Yok') },
      { label: __('Planlanan ürün ve depo'), value: num(r.itemCount) },
    ],
    warningCount: r.warningCount,
    warnings: r.warnings.map((w) => ({
      badge: { text: WARNINGS[w.kind].text, variant: WARNINGS[w.kind].variant },
      advice: WARNINGS[w.kind].advice,
      href: r.status === 'current' ? profileHref(ctx, w) : '',
      cells: [names.product(w.variantId), names.warehouse(w.warehouseId), w.no, num(w.qty), dmy(w.date), w.ready ? dmy(w.ready) : ''],
    })),
    links: { index: ctx.url('mrp-runs.index'), suggestions: ctx.url('mrp-suggestions.index') },
  })
}

export async function profile(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [items, names] = await Promise.all([ctx.queries.ask(ListMrpItems, {}), mrpNames(ctx)])
  const variantId = items.some((i) => i.variantId === ctx.query.variantId) ? str(ctx.query.variantId) : ''
  const places = items.filter((i) => i.variantId === variantId).map((i) => i.warehouseId)
  // Seçilen ürün o depoda planlanmadıysa planlandığı ilk depo gösterilir.
  const warehouseId = places.includes(str(ctx.query.warehouseId)) ? str(ctx.query.warehouseId) : (places[0] ?? '')
  const found = variantId ? await ctx.queries.ask(GetMrpProfile, { variantId, warehouseId }) : null
  const byLabel = (a: { label: string }, b: { label: string }) => a.label.localeCompare(b.label, 'tr')
  const lowest = found ? Math.min(Number(found.onHand), ...found.days.map((d) => Number(d.balance))) : 0
  return respond.view('manufacturing::mrp/profile', {
    planned: items.length > 0,
    values: { variantId, warehouseId },
    options: {
      variantId: [...new Set(items.map((i) => i.variantId))].map((value) => ({ value, label: names.product(value) })).sort(byLabel),
      warehouseId: [...new Set(variantId ? places : items.map((i) => i.warehouseId))].map((value) => ({ value, label: names.warehouse(value) })).sort(byLabel),
    },
    product: variantId ? names.product(variantId) : '',
    profile: found && {
      run: found.run?.number ?? '',
      tiles: [
        { title: __('Eldeki stok'), value: num(found.onHand), icon: 'ti ti-package' },
        { title: __('Emniyet stoğu'), value: num(found.safetyStock), icon: 'ti ti-shield' },
        { title: __('Öngörülen en düşük stok'), value: num(lowest), icon: 'ti ti-trending-down', ...(lowest < Number(found.safetyStock) ? { color: lowest < 0 ? 'danger' : 'warning' } : {}) },
      ],
      chart: {
        title: found.days.length > CHART_DAYS ? __('Gün sonu öngörülen stok (ilk {CHART_DAYS} hareketli gün)', { CHART_DAYS }) : __('Gün sonu öngörülen stok'),
        type: 'column',
        limit: CHART_DAYS,
        items: found.days.slice(0, CHART_DAYS).map((d) => ({ label: dmy(d.date).slice(0, 5), value: Number(d.balance), text: num(d.balance) })),
      },
      days: found.days.map((d) => ({ cells: [dmy(d.date), Number(d.incoming) ? num(d.incoming) : '', Number(d.outgoing) ? num(d.outgoing) : '', num(d.balance)], low: Number(d.balance) < 0 })),
      requirements: found.requirements.map((r) => ({
        demand: r.demand && demandView(ctx, r.demand),
        supply: r.supply && supplyView(ctx, r.supply),
        qty: num(r.qty),
        delay: r.delayDays ? __('{delayDays} gün', { delayDays: r.delayDays }) : '',
      })),
    },
    links: { action: ctx.url('mrp-profile.show'), runs: ctx.url('mrp-runs.index') },
  })
}
