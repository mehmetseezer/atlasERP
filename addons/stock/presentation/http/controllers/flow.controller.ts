/** Stok yönetimi · Depo işleri (toplama, paketleme, sevk, yerleştirme) ve transferde barkod okutma. */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { AddPackage, GetPickList, GetStockSettings, GetTransfer, GetWarehouseWork, ListWarehouses, PickTransfer, RemovePackage, ResolveScan, UndoPick } from '../../../contracts/index.ts'
import { formFailure, list, str } from '../form-errors.ts'
import { partnerNames } from '../owners.ts'
import { daysLate, dmy as trDate } from '../signals.ts'
import { TYPE_LABEL, headerOf, kindOf, lineFailure, page, readLines } from './transfers.controller.ts'

const TABS = translated([
  { id: 'receive', label: 'Gelecek mal', icon: 'ti ti-inbox' },
  { id: 'pick', label: 'Toplama', icon: 'ti ti-clipboard-list' },
  { id: 'pack', label: 'Paketleme', icon: 'ti ti-package' },
  { id: 'ship', label: 'Yola çıkacak', icon: 'ti ti-truck-delivery' },
  { id: 'putaway', label: 'Yerleştirme', icon: 'ti ti-stack-2' },
] as const)

/** Tek seferde toplanan ya da listesi alınan en çok emir */
const MAX_PICK = 100

export async function work(ctx: HttpRequestContext, failures: readonly string[] = []): Promise<HttpResponse> {
  const warehouses = await ctx.queries.ask(ListWarehouses, { activeOnly: true })
  const warehouseId = warehouses.find((w) => w.id === ctx.query.warehouseId)?.id ?? ''
  const jobs = await ctx.queries.ask(GetWarehouseWork, warehouseId ? { warehouseId } : {})
  const count = (t: (typeof TABS)[number]['id']) => (t === 'pick' ? jobs.pickOrders.length : jobs[t].length)
  // Sekme seçilmediyse toplama, o boşsa işi olan ilk sekme açılır.
  const tab = TABS.find((t) => t.id === ctx.query.tab)?.id ?? (count('pick') ? 'pick' : (TABS.find((t) => count(t.id))?.id ?? 'pick'))
  const today = localDate(new Date())
  const shown = tab === 'pick' ? jobs.pickOrders : jobs[tab]
  const [nameOf, canPick, canPrint] = await Promise.all([partnerNames(ctx, shown.map((t) => t.partnerId)), ctx.can('stock.transfer.validate'), ctx.can('stock.move.read')])
  const scanOnly = canPrint && (await ctx.queries.ask(GetStockSettings, {})).barcodeRequired
  const codes = new Map(warehouses.map((w) => [w.id, w.code]))
  const href = (t: string, w: string) => `${ctx.url('work.index')}?tab=${t}${w ? `&warehouseId=${w}` : ''}`
  const row = <T extends { warehouseId: string; scheduledDate: string }>(r: T, id: string) => ({
    ...r,
    warehouse: codes.get(r.warehouseId) ?? '',
    scheduled: trDate(r.scheduledDate),
    late: Math.max(0, daysLate(r.scheduledDate, today)),
    href: ctx.url('transfers.show', { id }),
  })
  return respond.view('stock::work/index', {
    tab,
    tabs: TABS.map((t) => ({ ...t, active: t.id === tab, count: count(t.id), href: href(t.id, warehouseId) })),
    filters: [{ label: __('Tüm depolar'), href: href(tab, ''), active: !warehouseId }, ...warehouses.map((w) => ({ label: w.name, href: href(tab, w.id), active: w.id === warehouseId }))],
    pick: jobs.pick.map((p) => row(p, p.transferId)),
    orders: shown.map((t) => ({
      originNo: '',
      ...row(t, t.id),
      partner: nameOf(t.partnerId),
      waiting: t.status === 'waiting',
      typeLabel: 'fromTransit' in t && t.fromTransit ? __('Başka depodan') : TYPE_LABEL[t.type],
      stageLabel: 'stage' in t ? (t.stage === 'inspect' ? __('Kontrol') : __('Yerleştirme')) : '',
    })),
    failures,
    picked: Number(ctx.query.picked) || 0,
    canPick: canPick && !scanOnly,
    scanOnly,
    warehouseId,
    links: { pick: ctx.url('work.pick'), pickList: ctx.url('work.pick-list') },
  }, failures.length ? 422 : 200)
}

/** Seçilen emirlerin tek toplama listesi, raf sırasıyla */
export async function pickList(ctx: HttpRequestContext): Promise<HttpResponse> {
  const given = ctx.query.ids
  const ids = (Array.isArray(given) ? given.map(str) : str(given).split(',')).filter(Boolean).slice(0, MAX_PICK)
  if (!ids.length) return respond.redirect(`${ctx.url('work.index')}?tab=pick`)
  const tasks = await ctx.queries.ask(GetPickList, { ids })
  return respond.view('stock::work/pick-list', { tasks: tasks.map((t) => ({ ...t, scheduled: trDate(t.scheduledDate) })), orders: [...new Set(tasks.map((t) => t.transferNo))], today: trDate(localDate(new Date())), links: { back: `${ctx.url('work.index')}?tab=pick` } })
}

/** Seçilen emirlerin ayrılmış malını toplandı sayar; eksiği olan emir atlanır ve nedeni yazılır. */
export async function pickMany(ctx: HttpRequestContext): Promise<HttpResponse> {
  const ids = list(ctx.body.ids).slice(0, MAX_PICK)
  if (ctx.body.print === '1') return respond.redirect(ids.length ? `${ctx.url('work.pick-list')}?ids=${ids.join(',')}` : `${ctx.url('work.index')}?tab=pick`)
  const failures: string[] = []
  let picked = 0
  for (const id of ids) {
    const doc = await ctx.queries.ask(GetTransfer, { id })
    if (doc.status === 'waiting') {
      failures.push(__('{number}: eksik malı var; emrin sayfasından toplayın.', { number: doc.number }))
      continue
    }
    try {
      await ctx.commands.dispatch(PickTransfer, { id })
      picked++
    } catch (error) {
      failures.push(`${doc.number}: ${formFailure(error).message}`)
    }
  }
  return failures.length ? work(ctx, failures) : respond.redirect(`${ctx.url('work.index')}?tab=${ids.length ? `pick&picked=${picked}` : 'pick'}`)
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
