/** Stok yönetimi · Depo işleri (toplama, paketleme, sevk, yerleştirme) ve transferde barkod okutma. */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { AddPackage, GetTransfer, GetWarehouseWork, ListWarehouses, PickTransfer, RemovePackage, ResolveScan, UndoPick } from '../../../contracts/index.ts'
import { formFailure, str } from '../form-errors.ts'
import { headerOf, kindOf, lineFailure, page, readLines } from './transfers.controller.ts'

const TABS = translated([
  { id: 'pick', label: 'Toplama', icon: 'ti ti-clipboard-list' },
  { id: 'pack', label: 'Paketleme', icon: 'ti ti-package' },
  { id: 'ship', label: 'Sevke hazır', icon: 'ti ti-truck-delivery' },
  { id: 'putaway', label: 'Yerleştirme', icon: 'ti ti-stack-2' },
] as const)
const trDate = (iso: string) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '')

export async function work(ctx: HttpRequestContext): Promise<HttpResponse> {
  const tab = TABS.find((t) => t.id === ctx.query.tab)?.id ?? 'pick'
  const warehouses = await ctx.queries.ask(ListWarehouses, { activeOnly: true })
  const warehouseId = warehouses.find((w) => w.id === ctx.query.warehouseId)?.id ?? ''
  const jobs = await ctx.queries.ask(GetWarehouseWork, warehouseId ? { warehouseId } : {})
  const codes = new Map(warehouses.map((w) => [w.id, w.code]))
  const href = (t: string, w: string) => `${ctx.url('work.index')}?tab=${t}${w ? `&warehouseId=${w}` : ''}`
  const row = <T extends { warehouseId: string; scheduledDate: string }>(r: T, id: string) => ({
    ...r,
    warehouse: codes.get(r.warehouseId) ?? '',
    scheduled: trDate(r.scheduledDate),
    href: ctx.url('transfers.show', { id }),
  })
  return respond.view('stock::work/index', {
    tab,
    tabs: TABS.map((t) => ({ ...t, active: t.id === tab, count: t.id === 'pick' ? new Set(jobs.pick.map((p) => p.transferId)).size : jobs[t.id].length, href: href(t.id, warehouseId) })),
    filters: [{ label: __('Tüm depolar'), href: href(tab, ''), active: !warehouseId }, ...warehouses.map((w) => ({ label: w.name, href: href(tab, w.id), active: w.id === warehouseId }))],
    pick: jobs.pick.map((p) => row(p, p.transferId)),
    orders: tab === 'pick' ? [] : jobs[tab].map((t) => ({ originNo: '', ...row(t, t.id), stageLabel: 'stage' in t ? (t.stage === 'inspect' ? __('Kontrol') : __('Yerleştirme')) : '' })),
  })
}

/** Okutulan kod: emrin satırı ya da lokasyon. Tanınmayan kod 404 ile ve okunur bir mesajla döner. */
export async function scan(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await ctx.queries.ask(GetTransfer, { id: ctx.params.id! })
  try {
    const found = await ctx.queries.ask(ResolveScan, { code: str(ctx.query.code).trim(), transferId: doc.id })
    if (found.kind === 'product' && !found.transferLines.length)
      return respond.json({ error: { message: __('{variantCode} · {variantName} bu emirde yok.', { variantCode: found.variantCode, variantName: found.variantName }) } }, 422)
    return respond.json(found)
  } catch (error) {
    return respond.json({ error: { message: formFailure(error).message } }, error instanceof NotFoundError ? 404 : 422)
  }
}

export async function pick(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await ctx.queries.ask(GetTransfer, { id: ctx.params.id! })
  try {
    await ctx.commands.dispatch(PickTransfer, { id: doc.id, lines: readLines(ctx, doc) })
    return respond.redirect(`${ctx.url('transfers.show', { id: doc.id })}?saved=1`)
  } catch (error) {
    return page(ctx, kindOf(doc.type), doc, headerOf(doc), { failure: lineFailure(error, doc) }, 422)
  }
}

export async function undoPick(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await ctx.queries.ask(GetTransfer, { id: ctx.params.id! })
  try {
    await ctx.commands.dispatch(UndoPick, { id: doc.id })
    return respond.redirect(`${ctx.url('transfers.show', { id: doc.id })}?saved=1`)
  } catch (error) {
    return page(ctx, kindOf(doc.type), doc, headerOf(doc), { failure: formFailure(error) }, 422)
  }
}

export async function addPackage(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await ctx.queries.ask(GetTransfer, { id: ctx.params.id! })
  const weight = str(ctx.body.weight).trim()
  try {
    await ctx.commands.dispatch(AddPackage, {
      transferId: doc.id,
      ...(weight ? { weight } : {}),
      lines: doc.lines.map((l) => ({ lineId: l.id, qty: str(ctx.body[`pack_${l.id}`]).trim().replace(',', '.') || '0' })),
    })
    return respond.redirect(`${ctx.url('transfers.show', { id: doc.id })}?saved=1`)
  } catch (error) {
    const failure = lineFailure(error, doc)
    return page(ctx, kindOf(doc.type), doc, headerOf(doc), { failure: failure.fields.lines ? { ...failure, message: __('Koli kapatılamadı: {lines}.', { lines: failure.fields.lines }) } : failure }, 422)
  }
}

export async function removePackage(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await ctx.queries.ask(GetTransfer, { id: ctx.params.id! })
  try {
    await ctx.commands.dispatch(RemovePackage, { id: ctx.params.packageId! })
    return respond.redirect(`${ctx.url('transfers.show', { id: doc.id })}?saved=1`)
  } catch (error) {
    return page(ctx, kindOf(doc.type), doc, headerOf(doc), { failure: formFailure(error) }, 422)
  }
}
