/**
 * Stok yönetimi · Sayım: sayım listesi ve kayıt. Kayıt ekranı: taslakta kapsam, sayılırken her
 * satıra sayılan miktar (listede olmayan ürün için yeni satır), incelemede fark listesi.
 */
import { __, translated } from '@atlas/kernel'
import { gridPage, localDate, openRows, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CancelCount,
  CreateCount,
  GetCount,
  GetUnitCost,
  ListCounts,
  ListLocations,
  ListStockProducts,
  ListWarehouses,
  RecountLines,
  ReviewCount,
  SaveCountEntries,
  StartCount,
  ValidateCount,
  ZeroUncounted,
  type CountDto,
  type CountEntryInput,
  type CountStatus,
  type CountType,
  CountPanel,
} from '../../../contracts/index.ts'
import { flag, formFailure, list, str, type FormFailure } from '../form-errors.ts'
import { ownerNames } from '../owners.ts'

export const COUNT_BADGE: Record<CountStatus, { text: string; variant: string }> = translated({
  draft: { text: 'Taslak', variant: 'neutral' },
  in_progress: { text: 'Sayılıyor', variant: 'primary' },
  review: { text: 'İncelemede', variant: 'warning' },
  done: { text: 'Tamamlandı', variant: 'success' },
  cancelled: { text: 'İptal', variant: 'danger' },
})
const TYPE_LABEL: Record<CountType, string> = translated({ full: 'Tam sayım', cycle: 'Döngüsel (lokasyon)', product: 'Ürün sayımı' })
const STATUSES: readonly CountStatus[] = ['draft', 'in_progress', 'review', 'done', 'cancelled']
const FLOW: readonly CountStatus[] = ['draft', 'in_progress', 'review', 'done']
const trDate = (iso: string | null) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '')
const num = (v: unknown) => str(v).trim().replace(',', '.')

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const status = STATUSES.find((s) => s === ctx.query.status)
  const [rows, canCreate] = await Promise.all([ctx.queries.ask(ListCounts, status ? { status } : {}), ctx.can('stock.count.create')])
  return respond.view('stock::counts/index', {
    status: status ?? '',
    canCreate,
    ...gridPage(
      ctx.query,
      openRows(ctx.query, rows, ['draft', 'in_progress', 'review']).map((c) => ({ ...c, typeLabel: TYPE_LABEL[c.type], badge: COUNT_BADGE[c.status], day: trDate(c.countDate) })),
      [
        { value: 'number', label: __('Numara') },
        { value: 'locationPath', label: __('Lokasyon') },
      ]
    ),
    filters: [{ value: '', label: __('Tümü') }, ...STATUSES.map((s) => ({ value: s, label: COUNT_BADGE[s].text }))].map((f) => ({
      ...f,
      href: `${ctx.url('counts.index')}${f.value ? `?status=${f.value}` : ''}`,
      active: f.value === (status ?? ''),
    })),
    links: { create: ctx.url('counts.new'), show: (id: string) => ctx.url('counts.show', { id }) },
  })
}

interface Header {
  warehouseId: string
  locationId: string
  type: string
  variantIds: string[]
  countDate: string
  freeze: boolean
  notes: string
}
interface PageExtra {
  failure?: FormFailure
  saved?: string
  entryFailure?: FormFailure
}

async function page(ctx: HttpRequestContext, doc: CountDto | undefined, header: Header, extra: PageExtra, status?: number) {
  const [warehouses, locations, products, can] = await Promise.all([
    ctx.queries.ask(ListWarehouses, { activeOnly: true }),
    ctx.queries.ask(ListLocations, {}),
    ctx.queries.ask(ListStockProducts, {}),
    Promise.all(['create', 'validate'].map((a) => ctx.can(`stock.count.${a}`))),
  ])
  const [canCreate, canValidate] = can
  const s = doc?.status
  const actions: Array<{ text: string; icon: string; form: string }> = []
  if (doc && canCreate) {
    if (s === 'draft') actions.push({ text: __('Sayımı başlat'), icon: 'ti ti-arrow-right', form: 'act-start' })
    if (s === 'in_progress') actions.push({ text: __('İncelemeye al'), icon: 'ti ti-list-details', form: 'act-review' })
    if (s === 'in_progress' && doc.countedCount > 0 && doc.countedCount < doc.lineCount) actions.push({ text: __('Sayılmayanlara sıfır yaz'), icon: 'ti ti-circle-x', form: 'act-zero' })
  }
  if (doc && s === 'review' && canValidate) actions.push({ text: __('Doğrula'), icon: 'ti ti-circle-check', form: 'act-validate' })
  if (doc && canCreate && (s === 'draft' || s === 'in_progress' || s === 'review')) actions.push({ text: __('İptal et'), icon: 'ti ti-ban', form: 'act-cancel' })
  const nameOf = await ownerNames(ctx, doc?.lines ?? [])
  const current = FLOW.indexOf(s ?? 'draft')
  const scoped = doc ? locations.filter((l) => l.id === doc.locationId || l.path.startsWith(`${doc.locationPath}/`)) : []
  // Farkın güncel maliyetle değeri; karar verilirken büyük fark öne çıksın diye.
  const canValue = !!doc && (s === 'review' || s === 'done') && (await ctx.can('stock.valuation.read'))
  const costs = new Map<string, number>()
  if (canValue) for (const l of doc.lines) if (Number(l.difference) && !l.ownerId && !costs.has(l.variantId)) costs.set(l.variantId, Number((await ctx.queries.ask(GetUnitCost, { variantId: l.variantId, warehouseId: doc.warehouseId })).unitCost))
  const panels = doc ? await ctx.panels(CountPanel, { countId: doc.id, status: doc.status }) : []
  return respond.view(
    'stock::counts/form',
    {
      panels,
      doc: doc ?? null,
      header,
      editable: !doc && canCreate,
      entering: !!doc && s === 'in_progress' && canCreate,
      recounting: !!doc && s === 'review' && canCreate,
      canValue,
      badge: doc ? COUNT_BADGE[doc.status] : null,
      typeLabel: doc ? TYPE_LABEL[doc.type] : '',
      actions,
      steps: doc
        ? FLOW.map((st, i) => ({ label: COUNT_BADGE[st].text, state: s === 'cancelled' ? 'todo' : i < current ? 'done' : i === current ? 'current' : 'todo' }))
        : [],
      lines: (doc?.lines ?? []).map((l) => ({ ...l, ownerName: nameOf(l.ownerId), value: Number(l.difference) && costs.has(l.variantId) ? (Number(l.difference) * costs.get(l.variantId)!).toFixed(2) : '' })),
      options: {
        types: (Object.keys(TYPE_LABEL) as CountType[]).map((t) => ({ value: t, label: TYPE_LABEL[t] })),
        warehouses: warehouses.map((w) => ({ value: w.id, label: w.name, sublabel: w.code })),
        stock: locations.filter((l) => l.warehouseId).map((l) => ({ value: l.id, label: l.path, sublabel: l.name })),
        scoped: scoped.filter((l) => l.warehouseId).map((l) => ({ value: l.id, label: l.path, sublabel: l.name })),
        products: products.map((p) => ({ value: p.variantId, label: `${p.code} · ${p.name}`, sublabel: `${p.uomCode}${p.tracking === 'none' ? '' : p.tracking === 'lot' ? ' · lot takipli' : ' · seri takipli'}` })),
      },
      text: { day: trDate(doc?.countDate ?? null) },
      ...extra,
      // Yeni satır hataları `entries.N.alan` yolunda gelir; görünümde alan adıyla okunur.
      entryFields: Object.fromEntries(Object.entries(extra.entryFailure?.fields ?? {}).map(([k, v]) => [k.split('.').pop()!, v])),
      links: {
        index: ctx.url('counts.index'),
        action: ctx.url('counts.store'),
        act: (a: string) => (doc ? ctx.url(`counts.${a}`, { id: doc.id }) : ''),
        entries: doc ? ctx.url('counts.entries', { id: doc.id }) : '',
        recount: doc ? ctx.url('counts.recount', { id: doc.id }) : '',
        sheet: doc ? ctx.url('counts.sheet', { id: doc.id }) : '',
        mobile: doc ? ctx.url('counts.mobile', { id: doc.id }) : '',
        moves: ctx.url('moves.index'),
      },
    },
    status
  )
}

const readHeader = (ctx: HttpRequestContext): Header => {
  const raw = ctx.body.variantIds
  return {
    warehouseId: str(ctx.body.warehouseId),
    locationId: str(ctx.body.locationId),
    type: str(ctx.body.type) || 'full',
    variantIds: (Array.isArray(raw) ? raw : [raw]).map(str).filter(Boolean),
    countDate: str(ctx.body.countDate),
    freeze: flag(ctx.body.freeze),
    notes: str(ctx.body.notes).trim(),
  }
}

export async function create(ctx: HttpRequestContext): Promise<HttpResponse> {
  const warehouses = await ctx.queries.ask(ListWarehouses, { activeOnly: true })
  return page(ctx, undefined, {
    warehouseId: warehouses.length === 1 ? warehouses[0]!.id : '',
    locationId: '',
    type: 'full',
    variantIds: [],
    countDate: localDate(new Date()),
    freeze: true,
    notes: '',
  }, {})
}

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const h = readHeader(ctx)
  try {
    const doc = await ctx.commands.dispatch(CreateCount, {
      warehouseId: h.warehouseId,
      type: h.type as CountType,
      countDate: h.countDate,
      freeze: h.freeze,
      ...(h.locationId ? { locationId: h.locationId } : {}),
      ...(h.type === 'product' ? { variantIds: h.variantIds } : {}),
      ...(h.notes ? { notes: h.notes } : {}),
    })
    return respond.redirect(`${ctx.url('counts.show', { id: doc.id })}?saved=1`)
  } catch (error) {
    return page(ctx, undefined, h, { failure: formFailure(error) }, 422)
  }
}

const headerOf = (d: CountDto): Header => ({
  warehouseId: d.warehouseId,
  locationId: d.locationId,
  type: d.type,
  variantIds: [...d.variantIds],
  countDate: d.countDate,
  freeze: d.freeze,
  notes: d.notes,
})

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await ctx.queries.ask(GetCount, { id: ctx.params.id! })
  return page(ctx, doc, headerOf(doc), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

/** Satırlardaki sayılan miktarlar (`counted_<satır>`) ve isteğe bağlı yeni satır. Boş alan sayılmadı demektir. */
export async function entries(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await ctx.queries.ask(GetCount, { id: ctx.params.id! })
  const given: CountEntryInput[] = []
  for (const l of doc.lines) {
    const v = num(ctx.body[`counted_${l.id}`])
    if (v && v !== l.qtyCounted) given.push({ lineId: l.id, qtyCounted: v })
  }
  const newQty = num(ctx.body.newQty)
  if (str(ctx.body.newVariantId) || newQty)
    given.push({
      variantId: str(ctx.body.newVariantId),
      locationId: str(ctx.body.newLocationId) || doc.locationId,
      qtyCounted: newQty,
      ...(str(ctx.body.newLotCode).trim() ? { lotCode: str(ctx.body.newLotCode).trim() } : {}),
    })
  if (!given.length) return respond.redirect(ctx.url('counts.show', { id: doc.id }))
  try {
    await ctx.commands.dispatch(SaveCountEntries, { id: doc.id, entries: given })
    return respond.redirect(`${ctx.url('counts.show', { id: doc.id })}?saved=1`)
  } catch (error) {
    return page(ctx, doc, headerOf(doc), { entryFailure: formFailure(error), failure: formFailure(error) }, 422)
  }
}

/** İncelemede seçilen satırlar yeniden sayıma döner. */
export async function recount(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await ctx.queries.ask(GetCount, { id: ctx.params.id! })
  try {
    await ctx.commands.dispatch(RecountLines, { id: doc.id, lineIds: list(ctx.body.lineIds) })
    return respond.redirect(`${ctx.url('counts.show', { id: doc.id })}?saved=1`)
  } catch (error) {
    const failure = formFailure(error)
    return page(ctx, doc, headerOf(doc), { failure: failure.fields.lineIds ? { ...failure, message: __('Yeniden sayılacak satırları seçin.') } : failure }, 422)
  }
}

/** Kâğıtta sayım listesi; sayan etkilenmesin diye beklenen miktar yazılmaz. */
export async function sheet(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await ctx.queries.ask(GetCount, { id: ctx.params.id! })
  const lines = doc.lines.filter((l) => l.qtyCounted === null || doc.status !== 'in_progress')
  return respond.view('stock::counts/sheet', { doc, day: trDate(doc.countDate), typeLabel: TYPE_LABEL[doc.type], lines: [...lines].sort((a, b) => a.locationPath.localeCompare(b.locationPath) || a.variantCode.localeCompare(b.variantCode)), links: { back: ctx.url('counts.show', { id: doc.id }) } })
}

export function act(command: 'start' | 'review' | 'validate' | 'cancel' | 'zero') {
  const def = { zero: ZeroUncounted, start: StartCount, review: ReviewCount, validate: ValidateCount, cancel: CancelCount }[command]
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const doc = await ctx.queries.ask(GetCount, { id: ctx.params.id! })
    try {
      await ctx.commands.dispatch(def, { id: doc.id })
      return respond.redirect(`${ctx.url('counts.show', { id: doc.id })}?saved=1`)
    } catch (error) {
      return page(ctx, doc, headerOf(doc), { failure: formFailure(error) }, 422)
    }
  }
}
