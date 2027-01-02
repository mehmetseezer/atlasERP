/**
 * Stok sayımı (Modül Kitapçığı stock, iş kuralı 11, kabul 6). Sayım başlarken sayılacak alt
 * ağacın quants'ı listeye alınır (beklenen miktar); sonraki hareketler farka girmez. Doğrulamada
 * her fark sayım farkı lokasyonuna (ya da oradan) bir hareketle kapatılır ve değerleme kaydı
 * (`variance`) oluşur. Sayılmayan satır farka girmez.
 */
import { ConflictError, NotFoundError, ValidationError, __, sourceText, translated } from '@atlas/kernel'
import { ID, InputReader, type CommandHandlerRegistration, type HandlerContext, type QueryHandlerRegistration } from '@atlas/sdk'
import {
  CancelCount,
  CreateCount,
  GetCount,
  ListCounts,
  RecountLines,
  ReviewCount,
  SaveCountEntries,
  StartCount,
  ValidateCount,
  ValuationPostedV1,
  ZeroUncounted,
  type CountDto,
  type CountEntryInput,
  type CountInput,
  type CountLineDto,
  type CountStatus,
  type CountSummaryDto,
  type CountType,
} from '../contracts/index.ts'
import { QTY, format, isDecimal, parse } from '../domain/decimal.ts'
import { COUNT, COUNT_RESOURCE, SEQUENCES, type StockDeps } from './deps.ts'
import { countDifferenceAlert } from './alerts.ts'
import { isStock, lotFor, postMove, type PostedMove } from './moves.ts'
import type { StockProduct } from './ports/catalog.ts'
import type { CountLineRow, CountRow, LocationRow } from './rows.ts'
import { loadSettings } from './settings.ts'
import { inTransit, locationMap, subtree } from './stock-queries.ts'

type Ctx = HandlerContext
const DATE = /^\d{4}-\d{2}-\d{2}$/
const TYPES: readonly CountType[] = ['full', 'cycle', 'product']
const STATUSES: readonly CountStatus[] = ['draft', 'in_progress', 'review', 'done', 'cancelled']
const invalid = (issues: Array<{ path: string; message: string }>) => new ValidationError(__('Geçersiz girdi'), issues)

/** Durum makinesi: hangi eylem hangi durumdan yapılır. */
const FROM: Record<'start' | 'enter' | 'review' | 'validate' | 'cancel', readonly CountStatus[]> = {
  start: ['draft'],
  enter: ['in_progress'],
  review: ['in_progress'],
  validate: ['review'],
  cancel: ['draft', 'in_progress', 'review'],
}

const LABEL: Record<CountStatus, string> = translated({
  draft: 'taslak',
  in_progress: 'sayılıyor',
  review: 'incelemede',
  done: 'tamamlandı',
  cancelled: 'iptal',
})

function assertFrom(action: keyof typeof FROM, c: CountRow) {
  if (!FROM[action].includes(c.status)) throw new ConflictError(__('{number} sayımı {status} durumunda; bu işlem yapılamaz.', { number: c.number, status: LABEL[c.status] }))
}

async function load(deps: StockDeps, id: string): Promise<CountRow> {
  const c = await deps.t.counts.findOne({ id })
  if (!c) throw new NotFoundError(__('Sayım bulunamadı.'))
  return c
}

const diffOf = (l: CountLineRow) => (l.qty_counted === null ? null : parse(l.qty_counted, QTY) - parse(l.qty_expected, QTY))

async function productOf(deps: StockDeps, cache: Map<string, StockProduct | undefined>, variantId: string) {
  if (!cache.has(variantId)) cache.set(variantId, await deps.catalog.product(variantId))
  return cache.get(variantId)
}

async function toDto(deps: StockDeps, c: CountRow, all?: Map<string, LocationRow>): Promise<CountDto> {
  const locs = all ?? (await locationMap(deps))
  const rows = await deps.t.countLines.find({ count_id: c.id }, { orderBy: [['created_at', 'asc']] })
  const lots = new Map((await deps.t.lots.find()).map((l) => [l.id, l]))
  const products = new Map<string, StockProduct | undefined>()
  const lines: CountLineDto[] = []
  for (const l of rows) {
    const p = await productOf(deps, products, l.variant_id)
    const d = diffOf(l)
    lines.push({
      id: l.id,
      variantId: l.variant_id,
      variantCode: p?.code ?? '?',
      variantName: p?.name ?? __('Bilinmeyen ürün'),
      tracking: p?.tracking ?? 'none',
      locationId: l.location_id,
      locationPath: locs.get(l.location_id)?.path ?? '',
      lotCode: l.lot_id ? (lots.get(l.lot_id)?.code ?? null) : null,
      ownerId: l.owner_id,
      qtyExpected: l.qty_expected,
      qtyCounted: l.qty_counted,
      difference: d === null ? null : format(d, QTY),
      countedBy: l.counted_by,
      recount: l.recount === 1,
    })
  }
  lines.sort((a, b) => a.locationPath.localeCompare(b.locationPath) || a.variantCode.localeCompare(b.variantCode))
  return {
    ...summary(c, locs, rows),
    variantIds: JSON.parse(c.variant_ids) as string[],
    notes: c.notes,
    startedAt: c.started_at,
    doneAt: c.done_at,
    version: c.version,
    lines,
  }
}

function summary(c: CountRow, all: Map<string, LocationRow>, lines: readonly CountLineRow[]): CountSummaryDto {
  return {
    id: c.id,
    number: c.number,
    warehouseId: c.warehouse_id,
    locationId: c.location_id,
    locationPath: all.get(c.location_id)?.path ?? '',
    type: c.type,
    countDate: c.count_date,
    freeze: c.freeze === 1,
    status: c.status,
    lineCount: lines.length,
    countedCount: lines.filter((l) => l.qty_counted !== null).length,
    differenceCount: lines.filter((l) => (diffOf(l) ?? 0n) !== 0n).length,
  }
}

async function setStatus(deps: StockDeps, ctx: Ctx, c: CountRow, status: CountStatus, extra: Partial<CountRow> = {}) {
  const patch = { status, ...extra, updated_at: ctx.now().toISOString() }
  const version = await deps.t.counts.updateVersioned({ id: c.id }, c.version, patch)
  ctx.audit.resource(COUNT_RESOURCE, c.id, { status: { before: c.status, after: status } })
  return { ...c, ...patch, version }
}

/** Sayılacak stok lokasyonları (kökün alt ağacı, yalnızca depoya ait olanlar). */
function scope(all: Map<string, LocationRow>, c: CountRow) {
  const root = all.get(c.location_id)
  return new Set(root ? subtree(all.values(), root).filter((l) => isStock(l) && !inTransit(l)).map((l) => l.id) : [])
}

// ---------------------------------------------------------------------------------------------
// Girdi

function readCountInput(input: unknown): CountInput {
  const r = new InputReader(input)
  const warehouseId = r.text('warehouseId', { required: true, pattern: ID }) ?? ''
  const locationId = r.text('locationId', { pattern: ID })
  const type = (r.text('type', { required: true }) ?? 'full') as CountType
  if (!TYPES.includes(type)) r.issues.push({ path: 'type', message: __('full, cycle ya da product olmalı') })
  const variantIds = r.list('variantIds')
  if (variantIds.some((v) => !ID.test(v))) r.issues.push({ path: 'variantIds', message: __('geçersiz ürün') })
  if (type === 'product' && !variantIds.length) r.issues.push({ path: 'variantIds', message: __('ürün sayımında en az bir ürün seçin') })
  const countDate = r.text('countDate', { required: true, pattern: DATE }) ?? ''
  const freeze = r.bool('freeze')
  const notes = r.text('notes', { max: 1000 })
  r.done()
  return {
    warehouseId,
    type,
    countDate,
    ...(locationId ? { locationId } : {}),
    ...(variantIds.length ? { variantIds } : {}),
    ...(freeze !== undefined ? { freeze } : {}),
    ...(notes ? { notes } : {}),
  }
}

const idOnly = (input: unknown) => {
  const r = new InputReader(input)
  const id = r.text('id', { required: true, pattern: ID }) ?? ''
  r.done()
  return { id }
}

function readEntries(input: unknown): { id: string; entries: CountEntryInput[] } {
  const r = new InputReader(input)
  const id = r.text('id', { required: true, pattern: ID }) ?? ''
  const raw = (input as { entries?: unknown })?.entries
  if (!Array.isArray(raw) || !raw.length) r.issues.push({ path: 'entries', message: __('en az bir sayım girişi') })
  const entries = (Array.isArray(raw) ? raw : []).map((x, i) => {
    const lr = new InputReader(x ?? {})
    const lineId = lr.text('lineId', { pattern: ID })
    const variantId = lr.text('variantId', { pattern: ID })
    const locationId = lr.text('locationId', { pattern: ID })
    const lotCode = lr.text('lotCode', { max: 80 })
    const qtyCounted = lr.text('qtyCounted', { required: true }) ?? ''
    if (qtyCounted && (!isDecimal(qtyCounted, QTY) || parse(qtyCounted, QTY) < 0n)) lr.issues.push({ path: 'qtyCounted', message: __('sıfır ya da artı, en çok 3 basamak') })
    if (!lineId && (!variantId || !locationId)) lr.issues.push({ path: 'variantId', message: __('yeni satırda ürün ve lokasyon gerekli') })
    for (const issue of lr.issues) r.issues.push({ path: `entries.${i}.${issue.path}`, message: issue.message })
    return {
      qtyCounted,
      ...(lineId ? { lineId } : {}),
      ...(variantId ? { variantId } : {}),
      ...(locationId ? { locationId } : {}),
      ...(lotCode ? { lotCode } : {}),
    }
  })
  r.done()
  return { id, entries }
}

// ---------------------------------------------------------------------------------------------
// Akış

async function start(deps: StockDeps, ctx: Ctx, c: CountRow) {
  const all = await locationMap(deps)
  const inScope = scope(all, c)
  const only = new Set(JSON.parse(c.variant_ids) as string[])
  const now = ctx.now().toISOString()
  for (const q of await deps.t.quants.find()) {
    if (!inScope.has(q.location_id) || parse(q.qty, QTY) === 0n) continue
    if (c.type === 'product' && !only.has(q.variant_id)) continue
    await deps.t.countLines.insert({
      id: ctx.newId(),
      company_id: ctx.companyId!,
      count_id: c.id,
      variant_id: q.variant_id,
      location_id: q.location_id,
      lot_id: q.lot_id,
      owner_id: q.owner_id,
      qty_expected: q.qty,
      qty_counted: null,
      counted_by: null,
      move_id: null,
      recount: 0,
      created_at: now,
      updated_at: now,
    })
  }
  return setStatus(deps, ctx, c, 'in_progress', { started_at: now })
}

async function enter(deps: StockDeps, ctx: Ctx, c: CountRow, entries: readonly CountEntryInput[]) {
  const all = await locationMap(deps)
  const inScope = scope(all, c)
  const only = new Set(JSON.parse(c.variant_ids) as string[])
  const products = new Map<string, StockProduct | undefined>()
  const now = ctx.now().toISOString()
  const by = ctx.principal?.userId ?? null
  for (const [i, e] of entries.entries()) {
    const qty = format(parse(e.qtyCounted, QTY), QTY)
    if (e.lineId) {
      const line = await deps.t.countLines.findOne({ id: e.lineId, count_id: c.id })
      if (!line) throw invalid([{ path: `entries.${i}.lineId`, message: __('satır bu sayıma ait değil') }])
      await deps.t.countLines.update({ id: line.id }, { qty_counted: qty, counted_by: by, updated_at: now })
      continue
    }
    // Listede olmayan ürün bulundu: beklenen miktar sıfır.
    const p = await productOf(deps, products, e.variantId!)
    if (!p || p.type !== 'stockable') throw invalid([{ path: `entries.${i}.variantId`, message: __('stoklu ürün seçin') }])
    if (c.type === 'product' && !only.has(p.variantId)) throw invalid([{ path: `entries.${i}.variantId`, message: __('ürün bu sayımın kapsamında değil') }])
    if (!inScope.has(e.locationId!)) throw invalid([{ path: `entries.${i}.locationId`, message: __('lokasyon sayımın kapsamında değil') }])
    if (p.tracking !== 'none' && !e.lotCode) throw invalid([{ path: `entries.${i}.lotCode`, message: __('{code} lot/seri takipli; lot/seri numarası girin', { code: p.code }) }])
    if (p.tracking === 'serial' && parse(qty, QTY) > parse('1', QTY))
      throw invalid([{ path: `entries.${i}.qtyCounted`, message: __('seri numarası başına en çok 1') }])
    const lot = p.tracking === 'none' ? null : await lotFor(deps, ctx, p.variantId, e.lotCode!, p.tracking === 'serial')
    const existing = await deps.t.countLines.findOne({ count_id: c.id, variant_id: p.variantId, location_id: e.locationId!, lot_id: lot?.id ?? null, owner_id: null })
    if (existing) {
      await deps.t.countLines.update({ id: existing.id }, { qty_counted: qty, counted_by: by, updated_at: now })
      continue
    }
    await deps.t.countLines.insert({
      id: ctx.newId(),
      company_id: ctx.companyId!,
      count_id: c.id,
      variant_id: p.variantId,
      location_id: e.locationId!,
      lot_id: lot?.id ?? null,
      owner_id: null,
      qty_expected: format(0n, QTY),
      qty_counted: qty,
      counted_by: by,
      move_id: null,
      recount: 0,
      created_at: now,
      updated_at: now,
    })
  }
  ctx.audit.resource(COUNT_RESOURCE, c.id)
  return (await deps.t.counts.findOne({ id: c.id }))!
}

async function validate(deps: StockDeps, ctx: Ctx, c: CountRow) {
  const s = await loadSettings(deps)
  const all = await locationMap(deps)
  const loss = [...all.values()].find((l) => l.usage === 'inventory_loss')
  if (!loss) throw new ConflictError(__('Sayım farkı lokasyonu bulunamadı; depo tanımını kontrol edin.'))
  const lots = new Map((await deps.t.lots.find()).map((l) => [l.id, l]))
  const products = new Map<string, StockProduct | undefined>()
  const posted: PostedMove[] = []
  for (const l of await deps.t.countLines.find({ count_id: c.id }, { orderBy: [['created_at', 'asc']] })) {
    const d = diffOf(l)
    if (!d) continue
    const p = await productOf(deps, products, l.variant_id)
    const here = all.get(l.location_id)!
    const m = await postMove(deps, ctx, s, {
      variantId: l.variant_id,
      productLabel: p ? `${p.code} ${p.name}` : l.variant_id,
      qty: d > 0n ? d : -d,
      from: d > 0n ? loss : here,
      to: d > 0n ? here : loss,
      lot: l.lot_id ? (lots.get(l.lot_id) ?? null) : null,
      ownerId: l.owner_id,
      date: c.count_date,
      transferId: null,
      transferLineId: null,
      reason: sourceText('{number} sayım farkı', { number: c.number }),
      countId: c.id,
    })
    await deps.t.countLines.update({ id: l.id }, { move_id: m.move.id, updated_at: ctx.now().toISOString() })
    posted.push(m)
  }
  const done = await setStatus(deps, ctx, c, 'done', { done_at: ctx.now().toISOString() })
  const entries = posted.flatMap((p) => p.valuations)
  if (entries.length)
    ctx.publish(ValuationPostedV1, {
      transferId: null,
      countId: c.id,
      documentNo: c.number,
      date: c.count_date,
      currencyCode: await deps.catalog.currencyCode(),
      entries: entries.map((v) => ({ valuationId: v.id, moveId: v.move_id, variantId: v.variant_id, qty: v.qty, value: v.value, accountRole: v.account_role })),
    })
  if (posted.length) await ctx.activity.note(COUNT_RESOURCE, c.id, sourceText('{count} fark hareketi oluşturuldu.', { count: posted.length }))
  await countDifferenceAlert(deps, ctx, c, posted)
  return done
}

// ---------------------------------------------------------------------------------------------
// İşleyiciler

export function countQueryHandlers(deps: StockDeps) {
  const list: QueryHandlerRegistration<{ status?: CountStatus }, CountSummaryDto[]> = {
    query: ListCounts,
    access: COUNT.read,
    validate(input) {
      const r = new InputReader(input ?? {})
      const status = r.text('status') as CountStatus | undefined
      if (status && !STATUSES.includes(status)) r.issues.push({ path: 'status', message: __('geçersiz durum') })
      r.done()
      return status ? { status } : {}
    },
    async handle(input) {
      const all = await locationMap(deps)
      const rows = await deps.t.counts.find(input.status ? { status: input.status } : {}, { orderBy: [['count_date', 'desc'], ['number', 'desc']] })
      return Promise.all(rows.map(async (c) => summary(c, all, await deps.t.countLines.find({ count_id: c.id }))))
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, CountDto> = {
    query: GetCount,
    access: COUNT.read,
    validate: idOnly,
    handle: async (input) => toDto(deps, await load(deps, input.id)),
  }
  return [list, get]
}

export function countCommandHandlers(deps: StockDeps) {
  const create: CommandHandlerRegistration<CountInput, CountDto> = {
    command: CreateCount,
    access: COUNT.create,
    validate: readCountInput,
    async handle(input, ctx) {
      const w = await deps.t.warehouses.findOne({ id: input.warehouseId })
      if (!w || w.is_active !== 1) throw invalid([{ path: 'warehouseId', message: __('etkin bir depo seçin') }])
      const all = await locationMap(deps)
      const root = all.get(input.locationId ?? w.stock_location_id)
      if (!root || root.warehouse_id !== w.id) throw invalid([{ path: 'locationId', message: __('lokasyon bu depoya ait değil') }])
      const s = await loadSettings(deps)
      const now = ctx.now().toISOString()
      const row: CountRow = {
        id: ctx.newId(),
        company_id: ctx.companyId!,
        number: await ctx.sequences.next(SEQUENCES.count.code),
        warehouse_id: w.id,
        location_id: root.id,
        type: input.type,
        variant_ids: JSON.stringify(input.type === 'product' ? (input.variantIds ?? []) : []),
        count_date: input.countDate,
        freeze: (input.freeze ?? s.count_freeze === 1) ? 1 : 0,
        status: 'draft',
        notes: input.notes ?? '',
        started_at: null,
        done_at: null,
        created_at: now,
        updated_at: now,
        version: 1,
      }
      await deps.t.counts.insert(row)
      ctx.audit.resource(COUNT_RESOURCE, row.id)
      return toDto(deps, row, all)
    },
  }

  const step = (
    command: typeof StartCount,
    action: keyof typeof FROM,
    access: { permission: string },
    run: (c: CountRow, ctx: Ctx) => Promise<CountRow>
  ): CommandHandlerRegistration<{ id: string }, CountDto> => ({
    command,
    access,
    validate: idOnly,
    async handle(input, ctx) {
      const c = await load(deps, input.id)
      assertFrom(action, c)
      return toDto(deps, await run(c, ctx))
    },
  })

  const entries: CommandHandlerRegistration<{ readonly id: string; readonly entries: readonly CountEntryInput[] }, CountDto> = {
    command: SaveCountEntries,
    access: COUNT.create,
    validate: readEntries,
    async handle(input, ctx) {
      const c = await load(deps, input.id)
      assertFrom('enter', c)
      return toDto(deps, await enter(deps, ctx, c, input.entries))
    },
  }

  const recount: CommandHandlerRegistration<{ readonly id: string; readonly lineIds: readonly string[] }, CountDto> = {
    command: RecountLines,
    access: COUNT.create,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const lineIds = r.list('lineIds', { pattern: ID, max: 1000 })
      if (!lineIds.length) r.issues.push({ path: 'lineIds', message: __('yeniden sayılacak satırları seçin') })
      r.done()
      return { id, lineIds }
    },
    async handle(input, ctx) {
      const c = await load(deps, input.id)
      if (c.status !== 'review') throw new ConflictError(__('{number} sayımı incelemede değil; satır yeniden saydırılamaz.', { number: c.number }))
      const wanted = new Set(input.lineIds)
      const lines = (await deps.t.countLines.find({ count_id: c.id })).filter((l) => wanted.has(l.id))
      if (lines.length !== wanted.size) throw invalid([{ path: 'lineIds', message: __('satır bu sayıma ait değil') }])
      for (const l of lines) await deps.t.countLines.update({ id: l.id }, { qty_counted: null, counted_by: null, recount: 1, updated_at: ctx.now().toISOString() })
      await ctx.activity.note(COUNT_RESOURCE, c.id, sourceText('{count} satır yeniden sayıma gönderildi.', { count: lines.length }))
      return toDto(deps, await setStatus(deps, ctx, c, 'in_progress'))
    },
  }

  const zero: CommandHandlerRegistration<{ id: string }, CountDto> = {
    command: ZeroUncounted,
    access: COUNT.create,
    validate: idOnly,
    async handle(input, ctx) {
      const c = await load(deps, input.id)
      assertFrom('enter', c)
      const lines = (await deps.t.countLines.find({ count_id: c.id })).filter((l) => l.qty_counted === null)
      if (!lines.length) throw new ConflictError(__('{number}: sayılmamış satır yok.', { number: c.number }))
      for (const l of lines) await deps.t.countLines.update({ id: l.id }, { qty_counted: format(0n, QTY), counted_by: ctx.principal?.userId ?? null, updated_at: ctx.now().toISOString() })
      await ctx.activity.note(COUNT_RESOURCE, c.id, sourceText('Sayılmayan {count} satıra sıfır yazıldı.', { count: lines.length }))
      return toDto(deps, c)
    },
  }

  return [
    recount,
    zero,
    create,
    step(StartCount, 'start', COUNT.create, (c, ctx) => start(deps, ctx, c)),
    entries,
    step(ReviewCount, 'review', COUNT.create, async (c, ctx) => {
      if (!(await deps.t.countLines.find({ count_id: c.id })).some((l) => l.qty_counted !== null))
        throw new ConflictError(__('{number}: henüz hiçbir satır sayılmadı.', { number: c.number }))
      return setStatus(deps, ctx, c, 'review')
    }),
    step(ValidateCount, 'validate', COUNT.validate, (c, ctx) => validate(deps, ctx, c)),
    step(CancelCount, 'cancel', COUNT.create, (c, ctx) => setStatus(deps, ctx, c, 'cancelled')),
  ]
}
