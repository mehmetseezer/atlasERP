/** Stok yönetimi · Stok · Fire ve düzeltme: kırılan, süresi geçen, kaybolan ya da bulunan malın gerekçeli fişi (ADR-0079). */
import { Quantity, __, translated } from '@atlas/kernel'
import { gridPage, localDate, openRows, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  ADJUSTMENT_REASONS,
  ApproveAdjustment,
  CancelAdjustment,
  CreateAdjustment,
  GetAdjustment,
  ListAdjustments,
  ListLocations,
  ListQuants,
  ListStockAlertUsers,
  ListStockProducts,
  ListWarehouses,
  ReturnAdjustment,
  SubmitAdjustment,
  UpdateAdjustment,
  type AdjustmentDto,
  type AdjustmentLineInput,
  type AdjustmentReason,
  type AdjustmentStatus,
  type QuantDto,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import { ownerNames } from '../owners.ts'
import { dmy } from '../signals.ts'

const REASON: Record<AdjustmentReason, string> = translated({ damaged: 'Kırık ya da hasarlı', expired: 'Son kullanma tarihi geçti', sample: 'Numune', lost: 'Kayıp', found: 'Fazla çıktı (bulundu)' })
const BADGE: Record<AdjustmentStatus, { text: string; variant: string }> = translated({
  draft: { text: 'Taslak', variant: 'neutral' },
  submitted: { text: 'Onay bekliyor', variant: 'warning' },
  done: { text: 'Onaylandı', variant: 'success' },
  cancelled: { text: 'İptal', variant: 'danger' },
})
const STATUSES = Object.keys(BADGE) as AdjustmentStatus[]
const FLOW: readonly AdjustmentStatus[] = ['draft', 'submitted', 'done']
const num = (v: unknown) => str(v).trim().replace(',', '.')

const userNames = async (ctx: HttpRequestContext) => new Map((await ctx.can('stock.move.read')) ? (await ctx.queries.ask(ListStockAlertUsers, {})).map((u) => [u.id, u.name]) : [])

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const status = STATUSES.find((s) => s === ctx.query.status)
  const [rows, canCreate, canValue, users] = await Promise.all([ctx.queries.ask(ListAdjustments, status ? { status } : {}), ctx.can('stock.adjustment.create'), ctx.can('stock.valuation.read'), userNames(ctx)])
  const warehouses = new Map((await ctx.can('stock.move.read')) ? (await ctx.queries.ask(ListWarehouses, {})).map((w) => [w.id, w.name]) : [])
  return respond.view('stock::adjustments/index', {
    status: status ?? '',
    canCreate,
    canValue,
    ...gridPage(
      ctx.query,
      openRows(ctx.query, rows, ['draft', 'submitted']).map((a) => ({ ...a, reasonText: REASON[a.reason], badge: BADGE[a.status], day: dmy(a.date), warehouse: warehouses.get(a.warehouseId) ?? '', by: users.get(a.createdBy ?? '') ?? '' })),
      [
        { value: 'number', label: __('Numara') },
        { value: 'reasonText', label: __('Sebep') },
        { value: 'by', label: __('Açan') },
      ]
    ),
    filters: [{ value: '', label: __('Tümü') }, ...STATUSES.map((s) => ({ value: s, label: BADGE[s].text }))].map((f) => ({ ...f, href: `${ctx.url('adjustments.index')}${f.value ? `?status=${f.value}` : ''}`, active: f.value === (status ?? '') })),
    links: { create: ctx.url('adjustments.new'), show: (id: string) => ctx.url('adjustments.show', { id }) },
  })
}

interface Header {
  warehouseId: string
  reason: string
  date: string
  notes: string
}
const readHeader = (ctx: HttpRequestContext): Header => ({ warehouseId: str(ctx.body.warehouseId), reason: str(ctx.body.reason), date: str(ctx.body.date), notes: str(ctx.body.notes).trim() })

/** Raftaki malın seçenek değeri: ürün, raf, lot ve sahip */
const quantKey = (q: Pick<QuantDto, 'variantId' | 'locationId' | 'lotCode' | 'ownerId'>) => [q.variantId, q.locationId, q.ownerId ?? '', q.lotCode ?? ''].join('|')
function fromKey(key: string): Omit<AdjustmentLineInput, 'qty'> {
  const [variantId = '', locationId = '', ownerId = '', ...lot] = key.split('|')
  return { variantId, locationId, ...(ownerId ? { ownerId } : {}), ...(lot.join('|') ? { lotCode: lot.join('|') } : {}) }
}
const asInput = (l: AdjustmentDto['lines'][number]): AdjustmentLineInput => ({ variantId: l.variantId, locationId: l.locationId, qty: l.qty, ...(l.lotCode ? { lotCode: l.lotCode } : {}), ...(l.ownerId ? { ownerId: l.ownerId } : {}) })

interface Extra {
  failure?: FormFailure
  lineFailure?: FormFailure
  saved?: string
  /** Stok listesinden seçilmiş raf */
  quant?: string
}

async function page(ctx: HttpRequestContext, doc: AdjustmentDto | undefined, header: Header, extra: Extra, status?: number): Promise<HttpResponse> {
  const [canCreate, canApprove, canValue, sees] = await Promise.all([ctx.can('stock.adjustment.create'), ctx.can('stock.adjustment.approve'), ctx.can('stock.valuation.read'), ctx.can('stock.move.read')])
  const s = doc?.status
  const editable = !!canCreate && (!doc || s === 'draft') && !!sees
  const warehouseId = doc?.warehouseId ?? header.warehouseId
  const [warehouses, locations, quants, products, users] = await Promise.all([
    sees ? ctx.queries.ask(ListWarehouses, {}) : [],
    sees && editable && doc?.reason === 'found' ? ctx.queries.ask(ListLocations, { warehouseId }) : [],
    sees && editable && warehouseId && doc?.reason !== 'found' ? ctx.queries.ask(ListQuants, { warehouseId }) : [],
    sees && editable && doc?.reason === 'found' ? ctx.queries.ask(ListStockProducts, {}) : [],
    userNames(ctx),
  ])
  const nameOf = await ownerNames(ctx, [...(doc?.lines ?? []), ...quants])
  const actions: Array<{ text: string; icon: string; form: string; primary?: boolean }> = []
  if (doc && canCreate && s === 'draft') actions.push({ text: __('Onaya gönder'), icon: 'ti ti-check', form: 'act-submit' })
  if (doc && canApprove && s === 'submitted') actions.push({ text: __('Onayla'), icon: 'ti ti-circle-check', form: 'act-approve', primary: true })
  if (doc && canCreate && (s === 'draft' || s === 'submitted')) actions.push({ text: __('İptal et'), icon: 'ti ti-ban', form: 'act-cancel' })
  const free = (q: QuantDto) => Quantity.parse(q.qty, 'x', 3).subtract(Quantity.parse(q.reservedQty, 'x', 3)).toDecimalString()
  const at = FLOW.indexOf(s ?? 'draft')
  const chosen = quants.find((q) => quantKey(q) === extra.quant)
  return respond.view(
    'stock::adjustments/form',
    {
      doc: doc ?? null,
      header,
      editable,
      canValue,
      returning: !!doc && canApprove && s === 'submitted',
      badge: doc ? BADGE[doc.status] : null,
      reasonText: doc ? REASON[doc.reason] : '',
      actions,
      steps: doc ? FLOW.map((x, i) => ({ label: BADGE[x].text, state: s === 'cancelled' ? 'todo' : i < at || s === 'done' ? 'done' : i === at ? 'current' : 'todo' })) : [],
      warehouse: warehouses.find((w) => w.id === warehouseId)?.name ?? '',
      people: { by: users.get(doc?.createdBy ?? '') ?? '', approved: users.get(doc?.approvedBy ?? '') ?? '' },
      day: dmy(doc?.date ?? null),
      lines: (doc?.lines ?? []).map((l) => ({ ...l, ownerName: nameOf(l.ownerId) })),
      chosen: chosen ? { key: quantKey(chosen), label: `${chosen.variantCode} · ${chosen.variantName}`, place: chosen.locationPath, lotCode: chosen.lotCode ?? '', free: free(chosen) } : null,
      expired: !!doc && editable && doc.reason === 'expired' && quants.some((q) => q.expiryDate && q.expiryDate < localDate(new Date())),
      options: {
        reasons: ADJUSTMENT_REASONS.map((r) => ({ value: r, label: REASON[r] })),
        warehouses: warehouses.filter((w) => w.isActive).map((w) => ({ value: w.id, label: w.name, sublabel: w.code })),
        quants: quants.map((q) => ({
          value: quantKey(q),
          label: `${q.variantCode} · ${q.variantName}`,
          sublabel: [q.locationPath, q.lotCode, q.expiryDate ? __('SKT {date}', { date: dmy(q.expiryDate) }) : '', nameOf(q.ownerId), __('{free} boşta', { free: free(q) })].filter(Boolean).join(' · '),
        })),
        locations: locations.filter((l) => l.warehouseId && !(l.isSystem && l.usage === 'transit')).map((l) => ({ value: l.id, label: l.path, sublabel: l.name })),
        products: products.map((p) => ({ value: p.variantId, label: `${p.code} · ${p.name}`, sublabel: p.uomCode })),
      },
      ...extra,
      links: {
        index: ctx.url('adjustments.index'),
        action: doc ? ctx.url('adjustments.update', { id: doc.id }) : ctx.url('adjustments.store'),
        act: (a: string) => (doc ? ctx.url(`adjustments.${a}`, { id: doc.id }) : ''),
        lines: doc ? ctx.url('adjustments.lines.store', { id: doc.id }) : '',
        removeLine: (lineId: string) => (doc ? ctx.url('adjustments.lines.remove', { id: doc.id, lineId }) : ''),
      },
    },
    status
  )
}

const headerOf = (d: AdjustmentDto): Header => ({ warehouseId: d.warehouseId, reason: d.reason, date: d.date, notes: d.notes })

export async function create(ctx: HttpRequestContext): Promise<HttpResponse> {
  const warehouses = (await ctx.can('stock.move.read')) ? await ctx.queries.ask(ListWarehouses, { activeOnly: true }) : []
  const warehouseId = warehouses.find((w) => w.id === ctx.query.warehouseId)?.id ?? (warehouses.length === 1 ? warehouses[0]!.id : '')
  const reason = ADJUSTMENT_REASONS.find((r) => r === ctx.query.reason) ?? 'damaged'
  return page(ctx, undefined, { warehouseId, reason, date: localDate(new Date()), notes: '' }, { quant: str(ctx.query.quant) })
}

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const h = readHeader(ctx)
  const quant = str(ctx.body.quant)
  try {
    const doc = await ctx.commands.dispatch(CreateAdjustment, { warehouseId: h.warehouseId, reason: h.reason as AdjustmentReason, date: h.date, ...(h.notes ? { notes: h.notes } : {}), lines: quant ? [{ ...fromKey(quant), qty: num(ctx.body.qty) }] : [] })
    return respond.redirect(ctx.url('adjustments.show', { id: doc.id }))
  } catch (error) {
    const failure = formFailure(error)
    const fields = Object.fromEntries(Object.entries(failure.fields).map(([k, v]) => [k.replace(/^lines\.0\./, ''), v]))
    return page(ctx, undefined, h, { failure: { ...failure, fields }, quant }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await ctx.queries.ask(GetAdjustment, { id: ctx.params.id! })
  return page(ctx, doc, headerOf(doc), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

/** Satır hatası, hangi üründe olduğu mesajda yazılarak gösterilir. */
function named(error: unknown, doc: AdjustmentDto): FormFailure {
  const failure = formFailure(error)
  const lines = Object.entries(failure.fields).flatMap(([path, message]) => {
    const line = doc.lines[Number(/^lines\.(\d+)\./.exec(path)?.[1] ?? NaN)]
    return line ? [`${line.variantCode}: ${message}`] : []
  })
  return lines.length ? { ...failure, message: `${lines.join('; ')}.` } : failure
}

const save = (ctx: HttpRequestContext, doc: AdjustmentDto, h: Header, version: number, lines: readonly AdjustmentLineInput[]) =>
  ctx.commands.dispatch(UpdateAdjustment, { id: doc.id, version, date: h.date, ...(h.notes ? { notes: h.notes } : {}), lines })

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await ctx.queries.ask(GetAdjustment, { id: ctx.params.id! })
  const h = { ...headerOf(doc), date: str(ctx.body.date), notes: str(ctx.body.notes).trim() }
  const lines = doc.lines.map((l) => ({ ...asInput(l), qty: num(ctx.body[`line_qty_${l.id}`]) || l.qty }))
  try {
    await save(ctx, doc, h, Number(ctx.body.version) || doc.version, lines)
    return respond.redirect(`${ctx.url('adjustments.show', { id: doc.id })}?saved=1`)
  } catch (error) {
    return page(ctx, { ...doc, lines: doc.lines.map((l, i) => ({ ...l, qty: lines[i]!.qty })) }, h, { failure: named(error, doc) }, 422)
  }
}

/** Raftan seçilen mal, bulunan mal ya da süresi geçmiş lotların tümü satır olarak eklenir. */
export async function addLine(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await ctx.queries.ask(GetAdjustment, { id: ctx.params.id! })
  const before = doc.lines.map(asInput)
  let added: AdjustmentLineInput[]
  if (ctx.body.expired === '1') {
    const today = localDate(new Date())
    const has = new Set(doc.lines.map(quantKey))
    added = (await ctx.queries.ask(ListQuants, { warehouseId: doc.warehouseId })).filter((q) => q.expiryDate && q.expiryDate < today && Number(q.qty) > 0 && !has.has(quantKey(q))).map((q) => ({ ...fromKey(quantKey(q)), qty: q.qty }))
  } else {
    const lotCode = str(ctx.body.lotCode).trim()
    added = [doc.reason === 'found' ? { variantId: str(ctx.body.variantId), locationId: str(ctx.body.locationId), qty: num(ctx.body.qty), ...(lotCode ? { lotCode } : {}) } : { ...fromKey(str(ctx.body.quant)), qty: num(ctx.body.qty) }]
  }
  try {
    await save(ctx, doc, headerOf(doc), doc.version, [...before, ...added])
    return respond.redirect(ctx.url('adjustments.show', { id: doc.id }))
  } catch (error) {
    const failure = formFailure(error)
    const prefix = `lines.${before.length}.`
    const fields = Object.fromEntries(Object.entries(failure.fields).filter(([k]) => k.startsWith(prefix)).map(([k, v]) => [k.slice(prefix.length), v]))
    return page(ctx, doc, headerOf(doc), { lineFailure: { ...failure, fields }, failure, quant: str(ctx.body.quant) }, 422)
  }
}

export async function removeLine(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await ctx.queries.ask(GetAdjustment, { id: ctx.params.id! })
  try {
    await save(ctx, doc, headerOf(doc), doc.version, doc.lines.filter((l) => l.id !== ctx.params.lineId).map(asInput))
    return respond.redirect(ctx.url('adjustments.show', { id: doc.id }))
  } catch (error) {
    return page(ctx, doc, headerOf(doc), { failure: formFailure(error) }, 422)
  }
}

export function act(command: 'submit' | 'approve' | 'cancel' | 'return') {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const doc = await ctx.queries.ask(GetAdjustment, { id: ctx.params.id! })
    try {
      if (command === 'return') await ctx.commands.dispatch(ReturnAdjustment, { id: doc.id, note: str(ctx.body.note).trim() })
      else await ctx.commands.dispatch({ submit: SubmitAdjustment, approve: ApproveAdjustment, cancel: CancelAdjustment }[command], { id: doc.id })
      return respond.redirect(`${ctx.url('adjustments.show', { id: doc.id })}?saved=1`)
    } catch (error) {
      return page(ctx, doc, headerOf(doc), { failure: named(error, doc) }, 422)
    }
  }
}
