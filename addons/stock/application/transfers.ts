/**
 * Transfer emirleri (Modül Kitapçığı stock, "Durum makinesi", iş kuralları 3, 5, 10):
 * mal kabul, sevk, depo transferi ve iadeler. Emir onaylanınca `ready` (stok yetmiyorsa `waiting`), doğrulanınca
 * hareketler oluşur; kısmi doğrulamada kalan için backorder. İki ve üç adımlı depoda sevkten önce toplama ve
 * paketleme (pick-pack.ts), kabulden sonra yerleştirme emri vardır (ADR-0043).
 */
import { ConflictError, NotFoundError, ValidationError, __, sourceText, translated } from '@atlas/kernel'
import {
  ID,
  InputReader,
  localDate,
  readPageRequest,
  tablePage,
  type CommandHandlerRegistration,
  type HandlerContext,
  type PageRequest,
  type PageResult,
  type QueryHandlerRegistration,
  type TableFilter,
} from '@atlas/sdk'
import {
  CancelTransfer,
  CanShip,
  CheckTransferAvailability,
  ConfirmTransfer,
  CreateTransfer,
  DeliveryDoneV1,
  DeliveryRequestedV1,
  GetTransfer,
  ListTransfers,
  ListTransfersBySource,
  ReceiptDestination,
  ReceiptDoneV1,
  ReturnReceivedV1,
  ReturnShippedV1,
  ReturnTransfer,
  SetTransferDocument,
  TransferCancelledV1,
  UpdateTransfer,
  UpdateTransport,
  ValidateTransfer,
  ValuationPostedV1,
  PageTransfers,
  type SourceRef,
  type TransferDto,
  type TransferFilter,
  type TransferInput,
  type TransferLineInput,
  type TransferStage,
  type TransferStatus,
  type TransferSummaryDto,
  type TransferType,
  type ValidateLineInput,
  type ValidateTransferResult,
} from '../contracts/index.ts'
import { COST, QTY, divRound, format, isDecimal, parse, rescale } from '../domain/decimal.ts'
import { FLOW, RETURN_TYPE, SEQUENCE_OF, TRANSFER_TYPES, canDo, isProduction } from '../domain/transfer.ts'
import { goodsOnTheWay, lowStockCheck } from './alerts.ts'
import { LOCATION_RESOURCE, SEQUENCES, TRANSFER, TRANSFER_RESOURCE, type StockDeps } from './deps.ts'
import { isStock, lotFor, postMove, type PostedMove } from './moves.ts'
import type { StockProduct } from './ports/catalog.ts'
import type { LocationRow, ReservationRow, TransferLineRow, TransferRow, WarehouseRow } from './rows.ts'
import { loadSettings, type StockSettings } from './settings.ts'
import { availableAt, isHeld, locationMap } from './stock-queries.ts'
import { release, reserve, reservedFor } from './reservations.ts'
import { requireScans } from './scan.ts'
import { chooseQuants, isPicked, isStaged, putBackPicked, quantKey, reserveParts, stagingOf, type StagedPart } from './staging.ts'

type Ctx = HandlerContext
const DATE = /^\d{4}-\d{2}-\d{2}$/
const OPEN = ['draft', 'waiting', 'ready'] as const
const STATUSES: readonly TransferStatus[] = ['draft', 'waiting', 'ready', 'done', 'cancelled']
const invalid = (issues: Array<{ path: string; message: string }>) => new ValidationError(__('Geçersiz girdi'), issues)
export const today = (ctx: Pick<Ctx, 'now'>) => localDate(ctx.now())

// ---------------------------------------------------------------------------------------------
// Girdi

const HEADER_TEXT = ['deliveryAddress', 'carrier', 'carrierTaxId', 'vehiclePlate', 'trailerPlate', 'driverName', 'driverNationalId', 'notes'] as const

function readLines(r: InputReader, input: unknown): TransferLineInput[] {
  const raw = (input as { lines?: unknown })?.lines
  if (!Array.isArray(raw) || raw.length === 0) {
    r.issues.push({ path: 'lines', message: __('en az bir satır gerekli') })
    return []
  }
  if (raw.length > 500) r.issues.push({ path: 'lines', message: __('en çok 500 satır') })
  return raw.map((line, i) => {
    const lr = new InputReader(line ?? {})
    const id = lr.text('id', { pattern: ID })
    const variantId = lr.text('variantId', { required: true, pattern: ID }) ?? ''
    const qty = lr.text('qty', { required: true }) ?? ''
    if (qty && (!isDecimal(qty, QTY) || parse(qty, QTY) <= 0n)) lr.issues.push({ path: 'qty', message: __('sıfırdan büyük, en çok 3 ondalık') })
    const uomCode = lr.text('uomCode', { pattern: /^[A-Z0-9]{1,3}$/ })
    const fromLocationId = lr.text('fromLocationId', { pattern: ID })
    const toLocationId = lr.text('toLocationId', { pattern: ID })
    const sourceLineId = lr.text('sourceLineId', { max: 64 })
    const unitCost = lr.text('unitCost')
    if (unitCost && (!isDecimal(unitCost, COST) || parse(unitCost, COST) < 0n)) lr.issues.push({ path: 'unitCost', message: __('en çok 4 ondalık, eksi olamaz') })
    for (const issue of lr.issues) r.issues.push({ path: `lines.${i}.${issue.path}`, message: issue.message })
    return {
      ...(id ? { id } : {}),
      variantId,
      qty,
      ...(uomCode ? { uomCode } : {}),
      ...(fromLocationId ? { fromLocationId } : {}),
      ...(toLocationId ? { toLocationId } : {}),
      ...(sourceLineId ? { sourceLineId } : {}),
      ...(unitCost ? { unitCost } : {}),
    }
  })
}

const TRANSPORT_TEXT = ['carrier', 'carrierTaxId', 'vehiclePlate', 'trailerPlate', 'driverName', 'driverNationalId'] as const

function checkTransport(r: InputReader, v: { readonly [key: string]: string }) {
  if (v.driverNationalId && !/^\d{11}$/.test(v.driverNationalId)) r.issues.push({ path: 'driverNationalId', message: __('11 haneli TCKN') })
  if (v.carrierTaxId && !/^\d{10,11}$/.test(v.carrierTaxId)) r.issues.push({ path: 'carrierTaxId', message: __('10 haneli VKN ya da 11 haneli TCKN') })
}

function readDocument(r: InputReader) {
  const documentNo = r.text('documentNo', { max: 60 })?.trim()
  const documentDate = r.text('documentDate', { pattern: DATE })
  return { ...(documentNo ? { documentNo } : {}), ...(documentDate ? { documentDate } : {}) }
}

function readHeader(r: InputReader) {
  const fromLocationId = r.text('fromLocationId', { pattern: ID })
  const toLocationId = r.text('toLocationId', { pattern: ID })
  const partnerId = r.text('partnerId', { pattern: ID })
  const ownerId = r.text('ownerId', { pattern: ID })
  const scheduledDate = r.text('scheduledDate', { required: true, pattern: DATE }) ?? ''
  const texts = Object.fromEntries(HEADER_TEXT.map((k) => [k, r.text(k, { max: k === 'notes' || k === 'deliveryAddress' ? 2000 : 120 }) ?? '']))
  checkTransport(r, texts)
  const document = readDocument(r)
  return {
    ...document,
    ...(fromLocationId ? { fromLocationId } : {}),
    ...(toLocationId ? { toLocationId } : {}),
    ...(partnerId ? { partnerId } : {}),
    ...(ownerId ? { ownerId } : {}),
    scheduledDate,
    ...texts,
  }
}

function readSource(input: unknown, r: InputReader) {
  const s = (input as { source?: unknown })?.source
  if (s === undefined || s === null) return {}
  const sr = new InputReader(s)
  const type = sr.text('type', { required: true, max: 60, pattern: /^[a-z]+\.[a-z-]+$/ }) ?? ''
  const id = sr.text('id', { required: true, max: 64 }) ?? ''
  const no = sr.text('no', { max: 60 }) ?? ''
  for (const issue of sr.issues) r.issues.push({ path: `source.${issue.path}`, message: issue.message })
  return { source: { type, id, no } }
}

export function readTransferInput(input: unknown): TransferInput {
  const r = new InputReader(input)
  const type = (r.text('type', { required: true }) ?? '') as TransferType
  if (type && !TRANSFER_TYPES.includes(type)) r.issues.push({ path: 'type', message: __('geçersiz transfer türü') })
  if (isProduction(type)) r.issues.push({ path: 'type', message: __('üretim hareketi iş emrinden açılır') })
  const warehouseId = r.text('warehouseId', { required: true, pattern: ID }) ?? ''
  const header = readHeader(r)
  const source = readSource(input, r)
  const lines = readLines(r, input)
  r.done()
  return { type, warehouseId, ...header, ...source, lines }
}

// ---------------------------------------------------------------------------------------------
// Çözümleme

interface Resolved {
  from: LocationRow
  to: LocationRow
  lines: Array<TransferLineInput & { product: StockProduct; from: LocationRow; to: LocationRow }>
}

/** Deponun karantina lokasyonu; yoksa ana lokasyonun altına açılır. */
export async function quarantineOf(deps: StockDeps, ctx: Ctx, w: WarehouseRow): Promise<LocationRow> {
  const found = (await deps.t.locations.find({ warehouse_id: w.id, usage: 'quarantine' }, { orderBy: [['path', 'asc']] }))[0]
  if (found) return found
  const now = ctx.now().toISOString()
  const row: LocationRow = {
    id: ctx.newId(),
    company_id: ctx.companyId!,
    warehouse_id: w.id,
    parent_id: w.stock_location_id,
    code: 'KARANTINA',
    path: `${w.code}/KARANTINA`,
    name: __('Karantina'),
    usage: 'quarantine',
    system_key: 'quarantine',
    partner_id: null,
    is_blocked: 0,
    barcode: '',
    is_active: 1,
    version: 1,
    created_at: now,
    updated_at: now,
  }
  await deps.t.locations.insert(row)
  ctx.audit.resource(LOCATION_RESOURCE, row.id)
  return row
}

/**
 * Genişleme noktası `stock.receipt-destination`: mal kabulde hedefi elle seçilmemiş satırın
 * lokasyonunu katkı yapan modül değiştirebilir (giriş kontrolü varsa karantina). Aynı deponun
 * stok lokasyonu olmayan cevap yok sayılır.
 */
async function applyReceiptDestination(
  deps: StockDeps,
  ctx: Ctx,
  all: Map<string, LocationRow>,
  type: TransferType,
  header: { warehouseId: string; partnerId: string | null; ownerId: string | null; sourceType: string },
  resolved: Resolved
): Promise<void> {
  // Carinin malı bizim giriş kontrolümüzden geçmez; karantina kararı kendi malımız içindir.
  if (type !== 'receipt' || header.ownerId) return
  for (const line of resolved.lines) {
    if (line.toLocationId) continue
    const answer = await ctx.extensions.provide(ReceiptDestination, {
      warehouseId: header.warehouseId,
      variantId: line.variantId,
      partnerId: header.partnerId,
      sourceType: header.sourceType,
      locationId: line.to.id,
    })
    if (!answer) continue
    if ('quarantine' in answer) {
      const w = await deps.t.warehouses.findOne({ id: header.warehouseId })
      if (w) line.to = await quarantineOf(deps, ctx, w)
      continue
    }
    const l = all.get(answer.locationId)
    if (l && l.warehouse_id === header.warehouseId) line.to = l
  }
}

async function virtualOf(deps: StockDeps, key: string): Promise<LocationRow> {
  const l = await deps.t.locations.findOne({ system_key: key })
  if (!l) throw new ConflictError(__('Sanal lokasyonlar açılmamış; önce bir depo tanımlayın.'))
  return l
}

/** Türe göre varsayılan lokasyonları doldurur ve depo tarafının bu depoda olduğunu denetler. */
async function resolve(
  deps: StockDeps,
  all: Map<string, LocationRow>,
  type: TransferType,
  warehouseId: string,
  input: Pick<TransferInput, 'fromLocationId' | 'toLocationId' | 'partnerId' | 'lines'>
): Promise<Resolved> {
  const w = await deps.t.warehouses.findOne({ id: warehouseId })
  if (!w) throw invalid([{ path: 'warehouseId', message: __('depo bulunamadı') }])
  if (w.is_active !== 1) throw invalid([{ path: 'warehouseId', message: __('depo pasif') }])
  const issues: Array<{ path: string; message: string }> = []
  const flow = FLOW[type]
  const pick = async (id: string | undefined, side: 'from' | 'to'): Promise<LocationRow | undefined> => {
    const kind = flow[side]
    if (id) {
      const l = all.get(id)
      if (!l || l.system_key === 'virtual') return issues.push({ path: `${side}LocationId`, message: __('lokasyon bulunamadı') }), undefined
      if (kind === 'stock' && (l.warehouse_id !== w.id || !isStock(l))) return issues.push({ path: `${side}LocationId`, message: __('bu deponun lokasyonu olmalı') }), undefined
      if (kind === 'pick' && !isStock(l)) return issues.push({ path: `${side}LocationId`, message: __('depo lokasyonu olmalı') }), undefined
      // Fason sevki müşteriye değil, bu deponun fasoncu lokasyonunadır: mal şirketin stokunda kalır.
      const subcontract = kind === 'customer' && l.partner_id !== null && l.partner_id === input.partnerId && l.warehouse_id === w.id
      if ((kind === 'supplier' || kind === 'customer' || kind === 'production') && isStock(l) && !subcontract) return issues.push({ path: `${side}LocationId`, message: __('karşı taraf sanal lokasyon olmalı') }), undefined
      return l
    }
    if (kind === 'stock') return all.get(w.stock_location_id)
    if (kind === 'pick') return issues.push({ path: `${side}LocationId`, message: __('hedef lokasyon seçin') }), undefined
    return virtualOf(deps, kind)
  }
  const from = await pick(input.fromLocationId, 'from')
  const to = await pick(input.toLocationId, 'to')
  if (from && to && from.id === to.id) issues.push({ path: 'toLocationId', message: __('kaynak ve hedef aynı olamaz') })
  const lines: Resolved['lines'] = []
  for (const [i, line] of input.lines.entries()) {
    const product = await deps.catalog.product(line.variantId)
    if (!product) {
      issues.push({ path: `lines.${i}.variantId`, message: __('ürün bulunamadı') })
      continue
    }
    if (product.type !== 'stockable') issues.push({ path: `lines.${i}.variantId`, message: __('{code} stoklu ürün değil', { code: product.code }) })
    if (line.uomCode && line.uomCode !== product.uomCode) {
      if (product.tracking !== 'none') issues.push({ path: `lines.${i}.uomCode`, message: __('takipli üründe stok birimi ({uomCode}) kullanılır', { uomCode: product.uomCode }) })
      else
        await deps.catalog.convert(product.variantId, '1', line.uomCode, product.uomCode).catch(() =>
          issues.push({ path: `lines.${i}.uomCode`, message: __('{uomCode} biriminden {uomCode2} birimine çevrim yok', { uomCode: line.uomCode, uomCode2: product.uomCode }) })
        )
    }
    const lf = line.fromLocationId ? all.get(line.fromLocationId) : from
    const lt = line.toLocationId ? all.get(line.toLocationId) : to
    const under = (l: LocationRow | undefined, parent: LocationRow | undefined) =>
      !!l && !!parent && (l.id === parent.id || l.path.startsWith(`${parent.path}/`))
    if (line.fromLocationId && !under(lf, from)) issues.push({ path: `lines.${i}.fromLocationId`, message: __('emrin kaynak lokasyonunun altında olmalı') })
    if (line.toLocationId && !under(lt, to)) issues.push({ path: `lines.${i}.toLocationId`, message: __('emrin hedef lokasyonunun altında olmalı') })
    if (lf && lt) lines.push({ ...line, product, from: lf, to: lt })
  }
  if (issues.length || !from || !to) throw invalid(issues)
  return { from, to, lines }
}

// ---------------------------------------------------------------------------------------------
// Görünüm

export async function toDto(deps: StockDeps, t: TransferRow, all?: Map<string, LocationRow>): Promise<TransferDto> {
  const locs = all ?? (await locationMap(deps))
  const lines = await deps.t.transferLines.find({ transfer_id: t.id }, { orderBy: [['sequence', 'asc']] })
  const moves = t.status === 'done' ? await deps.t.moves.find({ transfer_id: t.id }) : []
  const lots = new Map((await deps.t.lots.find()).map((l) => [l.id, l.code]))
  const out = []
  for (const l of lines) {
    const p = await deps.catalog.product(l.variant_id)
    const perLot = new Map<string, bigint>()
    for (const m of moves) if (m.transfer_line_id === l.id && m.lot_id) perLot.set(m.lot_id, (perLot.get(m.lot_id) ?? 0n) + parse(m.qty, QTY))
    out.push({
      id: l.id,
      sequence: l.sequence,
      variantId: l.variant_id,
      variantCode: p?.code ?? '?',
      variantName: p?.name ?? __('Bilinmeyen ürün'),
      tracking: p?.tracking ?? 'none',
      uomCode: l.uom_code,
      qtyDemand: l.qty_demand,
      qtyDone: l.qty_done,
      qtyPicked: l.qty_picked,
      qtyReserved: format(t.status === 'waiting' || t.status === 'ready' ? await reservedFor(deps, l.id) : 0n, QTY),
      fromLocationId: l.from_location_id,
      toLocationId: l.to_location_id,
      sourceLineId: l.source_line_id,
      unitCost: l.unit_cost,
      lots: [...perLot].map(([id, q]) => ({ code: lots.get(id) ?? '?', qty: format(q, QTY) })),
    })
  }
  return {
    id: t.id,
    number: t.number,
    type: t.type,
    status: t.status,
    warehouseId: t.warehouse_id,
    fromLocationId: t.from_location_id,
    fromLocationPath: locs.get(t.from_location_id)?.path ?? '',
    toLocationId: t.to_location_id,
    toLocationPath: locs.get(t.to_location_id)?.path ?? '',
    partnerId: t.partner_id,
    ownerId: t.owner_id,
    deliveryAddress: t.delivery_address,
    scheduledDate: t.scheduled_date,
    doneDate: t.done_date,
    source: t.source_type ? { type: t.source_type, id: t.source_id, no: t.source_no } : null,
    carrier: t.carrier,
    carrierTaxId: t.carrier_tax_id,
    vehiclePlate: t.vehicle_plate,
    trailerPlate: t.trailer_plate,
    driverName: t.driver_name,
    driverNationalId: t.driver_national_id,
    backorderOfId: t.backorder_of_id,
    returnOfId: t.return_of_id,
    steps: t.steps,
    stage: t.stage,
    originTransferId: t.origin_transfer_id,
    followUps: (await deps.t.transfers.find({ origin_transfer_id: t.id }, { orderBy: [['created_at', 'asc']] })).map((f) => ({ id: f.id, number: f.number, status: f.status, stage: f.stage })),
    documentNo: t.document_no,
    documentDate: t.document_date,
    notes: t.notes,
    lines: out,
    version: t.version,
    createdAt: t.created_at,
    updatedAt: t.updated_at,
  }
}

export async function load(deps: StockDeps, id: string, lock = false): Promise<TransferRow> {
  const t = lock ? await deps.t.transfers.lockForUpdate({ id }) : await deps.t.transfers.findOne({ id })
  if (!t) throw new NotFoundError(__('Transfer emri bulunamadı.'))
  return t
}

function assertAction(action: Parameters<typeof canDo>[0], t: TransferRow, verb: string) {
  if (!canDo(action, t.status)) throw new ConflictError(__('{number} {status} durumunda; {verb}.', { number: t.number, status: STATUS_LABEL[t.status], verb }))
}
export const STATUS_LABEL: Record<TransferStatus, string> = translated({
  draft: 'taslak',
  waiting: 'stok bekliyor',
  ready: 'hazır',
  done: 'tamamlandı',
  cancelled: 'iptal',
})

// ---------------------------------------------------------------------------------------------
// Yazma

const transportColumns = (input: Pick<TransferInput, (typeof TRANSPORT_TEXT)[number]>) => ({
  carrier: input.carrier ?? '',
  carrier_tax_id: input.carrierTaxId ?? '',
  vehicle_plate: (input.vehiclePlate ?? '').toUpperCase().replace(/\s+/g, ' '),
  trailer_plate: (input.trailerPlate ?? '').toUpperCase().replace(/\s+/g, ' '),
  driver_name: input.driverName ?? '',
  driver_national_id: input.driverNationalId ?? '',
})
const headerColumns = (input: Omit<TransferInput, 'type' | 'warehouseId' | 'lines'>) => ({
  partner_id: input.partnerId ?? null,
  owner_id: input.ownerId ?? null,
  delivery_address: input.deliveryAddress ?? '',
  scheduled_date: input.scheduledDate,
  ...transportColumns(input),
  document_no: input.documentNo ?? '',
  document_date: input.documentDate ?? null,
  notes: input.notes ?? '',
})

async function writeLines(deps: StockDeps, ctx: Ctx, transferId: string, lines: Resolved['lines'], extra: Array<Partial<TransferLineRow>> = []) {
  await deps.t.transferLines.delete({ transfer_id: transferId })
  for (const [i, l] of lines.entries())
    await deps.t.transferLines.insert({
      id: ctx.newId(),
      company_id: ctx.companyId!,
      transfer_id: transferId,
      sequence: i + 1,
      variant_id: l.variantId,
      uom_code: l.uomCode ?? l.product.uomCode,
      qty_demand: format(parse(l.qty, QTY), QTY),
      qty_done: format(0n, QTY),
      from_location_id: l.from.id,
      to_location_id: l.to.id,
      source_line_id: l.sourceLineId ?? '',
      unit_cost: l.unitCost ? format(parse(l.unitCost, COST), COST) : null,
      return_of_line_id: null,
      qty_picked: format(0n, QTY),
      final_location_id: null,
      ...extra[i],
    })
}

/** Tamamlanmış emrin iade belgelerindeki (iptaller hariç) miktar, asıl satıra göre */
async function returnedQty(deps: StockDeps, originId: string, except?: string): Promise<Map<string, bigint>> {
  const returned = new Map<string, bigint>()
  for (const x of (await deps.t.transfers.find({ return_of_id: originId })).filter((d) => d.status !== 'cancelled' && d.id !== except))
    for (const l of await deps.t.transferLines.find({ transfer_id: x.id }))
      if (l.return_of_line_id) returned.set(l.return_of_line_id, (returned.get(l.return_of_line_id) ?? 0n) + parse(x.status === 'done' ? l.qty_done : l.qty_demand, QTY))
  return returned
}

/** Yeniden yazılan satırların asıl satıra bağı: iade belgesinde bağ koparsa aynı mal iki kez iade edilebilirdi. */
async function lineLinks(deps: StockDeps, t: TransferRow, lines: readonly TransferLineInput[]): Promise<Array<Partial<TransferLineRow>>> {
  const rest = await deps.t.transferLines.find({ transfer_id: t.id }, { orderBy: [['sequence', 'asc']] })
  const links = lines.map((l) => {
    const at = rest.findIndex((x) => (l.id ? x.id === l.id : x.variant_id === l.variantId))
    const before = at < 0 ? undefined : rest.splice(at, 1)[0]
    return before ? { return_of_line_id: before.return_of_line_id, final_location_id: before.final_location_id } : {}
  })
  if (!t.return_of_id) return links
  const origin = new Map((await deps.t.transferLines.find({ transfer_id: t.return_of_id })).map((l) => [l.id, l]))
  const returned = await returnedQty(deps, t.return_of_id, t.id)
  const issues = links.flatMap((link, i) => {
    const source = link.return_of_line_id ? origin.get(link.return_of_line_id) : undefined
    const open = source ? parse(source.qty_done, QTY) - (returned.get(source.id) ?? 0n) : null
    return open !== null && parse(lines[i]!.qty, QTY) > open ? [{ path: `lines.${i}.qty`, message: __('en çok {QTY} iade edilebilir', { QTY: format(open, QTY) }) }] : []
  })
  if (issues.length) throw invalid(issues)
  return links
}

/** Malın sahibi var olan bir cari olmalı; cariler okunamıyorsa denetlenmez. */
async function assertOwner(deps: StockDeps, ownerId: string | undefined) {
  if (ownerId && (await deps.partners.list([ownerId]))?.length === 0) throw invalid([{ path: 'ownerId', message: __('cari bulunamadı') }])
}

/** Başka depoya giden malı karşı depo teslim alır (ADR-0079); ayar kapalıysa mal tek adımda yer değiştirir. */
const internalSteps = async (deps: StockDeps, to: LocationRow, warehouseId: string) => (to.warehouse_id !== warehouseId && (await loadSettings(deps)).transit_receipt === 1 ? 2 : 1)

/** Taslak emri açar; numara türün serisinden verilir. */
export async function createTransfer(
  deps: StockDeps,
  ctx: Ctx,
  input: TransferInput,
  extra: { backorderOfId?: string; returnOfId?: string; stage?: TransferStage; originTransferId?: string | null; lineExtras?: Array<Partial<TransferLineRow>> } = {}
): Promise<TransferRow> {
  await assertOwner(deps, input.ownerId)
  const all = await locationMap(deps)
  const resolved = await resolve(deps, all, input.type, input.warehouseId, input)
  const w = (await deps.t.warehouses.findOne({ id: input.warehouseId }))!
  const now = ctx.now().toISOString()
  const row: TransferRow = {
    id: ctx.newId(),
    company_id: ctx.companyId!,
    number: await ctx.sequences.next(SEQUENCES[SEQUENCE_OF[input.type]].code),
    type: input.type,
    status: 'draft',
    warehouse_id: input.warehouseId,
    from_location_id: resolved.from.id,
    to_location_id: resolved.to.id,
    ...headerColumns(input),
    done_date: null,
    source_type: input.source?.type ?? '',
    source_id: input.source?.id ?? '',
    source_no: input.source?.no ?? '',
    backorder_of_id: extra.backorderOfId ?? null,
    return_of_id: extra.returnOfId ?? null,
    // Fasoncuya giden mal depodan tek adımda çıkar.
    steps: input.type === 'receipt' ? w.receipt_steps : input.type === 'delivery' && !resolved.to.partner_id ? w.delivery_steps : input.type === 'internal' ? await internalSteps(deps, resolved.to, w.id) : 1,
    stage: extra.stage ?? '',
    origin_transfer_id: extra.originTransferId ?? null,
    version: 1,
    created_at: now,
    updated_at: now,
  }
  await applyReceiptDestination(deps, ctx, all, input.type, { warehouseId: input.warehouseId, partnerId: row.partner_id, ownerId: row.owner_id, sourceType: row.source_type }, resolved)
  await deps.t.transfers.insert(row)
  await writeLines(deps, ctx, row.id, resolved.lines, extra.lineExtras)
  ctx.audit.resource(TRANSFER_RESOURCE, row.id)
  if (row.type === 'delivery') await publishDeliveryRequested(deps, ctx, row)
  return row
}

/** `stock.delivery-requested.v1`: sevk emri oluştu (quality çıkış kontrolü hazırlığı için). */
async function publishDeliveryRequested(deps: StockDeps, ctx: Ctx, t: TransferRow): Promise<void> {
  const lines = await deps.t.transferLines.find({ transfer_id: t.id }, { orderBy: [['sequence', 'asc']] })
  ctx.publish(DeliveryRequestedV1, {
    transferId: t.id,
    transferNo: t.number,
    warehouseId: t.warehouse_id,
    sourceType: t.source_type,
    sourceId: t.source_id,
    sourceNo: t.source_no,
    partnerId: t.partner_id,
    ...(t.owner_id ? { ownerId: t.owner_id } : {}),
    scheduledDate: t.scheduled_date,
    lines: await Promise.all(
      lines.map(async (l) => ({ lineId: l.id, variantId: l.variant_id, qty: l.qty_demand, uomCode: l.uom_code, stockQty: await inStock(deps, l, parse(l.qty_demand, QTY)) }))
    ),
  })
}

/** Satır miktarını stok birimine çevirir (satır kaynak belgenin biriminde olabilir). */
export async function toStock(deps: StockDeps, line: TransferLineRow, qty: bigint, stockUom: string): Promise<bigint> {
  if (line.uom_code === stockUom || qty === 0n) return qty
  return parse(await deps.catalog.convert(line.variant_id, format(qty, QTY), line.uom_code, stockUom), QTY)
}

/** Sevk satırının stok birimindeki miktarı; quality muayenesi stok birimiyle tutulur. */
async function inStock(deps: StockDeps, line: TransferLineRow, qty: bigint): Promise<string> {
  const product = await deps.catalog.product(line.variant_id)
  return format(product ? await toStock(deps, line, qty, product.uomCode) : qty, QTY)
}

/**
 * Çıkış yapan emrin satırlarını rezerve eder (durum makinesi: `ready` = rezerve edildi).
 * Tamamı rezerve edilemezse `waiting`; negatif stok açıksa eksik kısım için de `ready`.
 */
export async function reserveLines(deps: StockDeps, ctx: Ctx, s: StockSettings, t: TransferRow): Promise<'ready' | 'waiting'> {
  const all = await locationMap(deps)
  const from = all.get(t.from_location_id)
  if (!from || !isStock(from)) return 'ready'
  let complete = true
  for (const l of await deps.t.transferLines.find({ transfer_id: t.id })) {
    const product = await deps.catalog.product(l.variant_id)
    if (!product) continue
    const open = await toStock(deps, l, parse(l.qty_demand, QTY) - parse(l.qty_done, QTY), product.uomCode)
    const need = open - (await reservedFor(deps, l.id))
    if (need <= 0n) continue
    const got = await reserve(deps, ctx, s, all, {
      variantId: l.variant_id,
      from: all.get(l.from_location_id)!,
      ownerId: t.owner_id,
      qty: need,
      sourceType: t.source_type || 'stock.transfer',
      sourceId: t.source_id || t.id,
      sourceLineId: l.source_line_id,
      transferLineId: l.id,
    })
    if (got < need) complete = false
  }
  return complete || (s.negative_stock === 1 && !t.owner_id) ? 'ready' : 'waiting'
}

/** Emrin rezervasyonunu çözer; toplanmış mal raflarına döner. */
export async function releaseTransfer(deps: StockDeps, ctx: Ctx, t: TransferRow) {
  if (isPicked(t)) return putBackPicked(deps, ctx, await loadSettings(deps), t)
  for (const l of await deps.t.transferLines.find({ transfer_id: t.id })) await release(deps, ctx, { transfer_line_id: l.id })
}

export async function setStatus(deps: StockDeps, ctx: Ctx, t: TransferRow, status: TransferStatus, patch: Partial<TransferRow> = {}) {
  const updated_at = ctx.now().toISOString()
  if (status === 'cancelled' && isPicked(t)) patch = { ...patch, stage: '' }
  await deps.t.transfers.update({ id: t.id }, { status, updated_at, version: t.version + 1, ...patch })
  ctx.audit.resource(TRANSFER_RESOURCE, t.id, { status: { before: t.status, after: status } })
  return { ...t, ...patch, status, updated_at, version: t.version + 1 }
}

/** Stok gelince `waiting` emirler kendiliğinden `ready` olur (durum makinesi); `first` kaynağının emirleri önce rezerve eder. */
export async function promoteWaiting(deps: StockDeps, ctx: Ctx, s: StockSettings, warehouseId: string, first?: SourceRef) {
  // Başka depodan istenen mal, onu isteyen sevk emrine ayrılır.
  const own = (t: TransferRow) => Number(!!first && ((t.source_type === first.type && t.source_id === first.id) || (first.type === 'stock.transfer' && t.id === first.id)))
  const waiting = await deps.t.transfers.find({ warehouse_id: warehouseId, status: 'waiting' })
  for (const t of waiting.sort((a, b) => own(b) - own(a)))
    if ((await reserveLines(deps, ctx, s, t)) === 'ready') await setStatus(deps, ctx, t, 'ready')
}

/** Doğrulama girdisinde lot/seri kırılımını doğrular. */
export function lotPlan(product: StockProduct, line: TransferLineRow, v: ValidateLineInput | undefined, done: bigint, incoming: boolean) {
  const label = product.code
  const lots = v?.lots ?? []
  if (product.tracking === 'none') {
    if (lots.length) throw invalid([{ path: `lines.${line.sequence - 1}.lots`, message: __('{label} lot/seri takipli değil', { label }) }])
    return []
  }
  if (!lots.length) {
    if (incoming) throw invalid([{ path: `lines.${line.sequence - 1}.lots`, message: __('{label}: {tracking} girilmeli (iş kuralı 5)', { label, tracking: product.tracking === 'serial' ? __('seri numaraları') : __('lot') }) }])
    return [] // çıkışta lotlar eldekinden seçilir
  }
  const total = lots.reduce((s, l) => s + parse(l.qty, QTY), 0n)
  if (total !== done) throw invalid([{ path: `lines.${line.sequence - 1}.lots`, message: __('{label}: lot miktarları toplamı {QTY} olmalı', { label, QTY: format(done, QTY) }) }])
  if (product.tracking === 'serial') {
    if (lots.some((l) => parse(l.qty, QTY) !== 1000n))
      throw invalid([{ path: `lines.${line.sequence - 1}.lots`, message: __('{label}: her seri numarası bir adettir', { label }) }])
    const codes = lots.map((l) => l.code)
    if (new Set(codes).size !== codes.length)
      throw invalid([{ path: `lines.${line.sequence - 1}.lots`, message: __('{label}: aynı seri numarası iki kez girildi', { label }) }])
  }
  return lots
}

export function readValidate(input: unknown): { id: string; lines?: ValidateLineInput[]; date?: string; documentNo?: string; documentDate?: string } {
  const r = new InputReader(input)
  const document = readDocument(r)
  const id = r.text('id', { required: true, pattern: ID }) ?? ''
  const date = r.text('date', { pattern: DATE })
  const raw = (input as { lines?: unknown })?.lines
  let lines: ValidateLineInput[] | undefined
  if (raw !== undefined) {
    if (!Array.isArray(raw)) r.issues.push({ path: 'lines', message: __('dizi olmalı') })
    else
      lines = raw.map((x, i) => {
        const lr = new InputReader(x ?? {})
        const lineId = lr.text('lineId', { required: true, pattern: ID }) ?? ''
        const qtyDone = lr.text('qtyDone', { required: true }) ?? ''
        if (qtyDone && (!isDecimal(qtyDone, QTY) || parse(qtyDone, QTY) < 0n)) lr.issues.push({ path: 'qtyDone', message: __('eksi olamaz, en çok 3 ondalık') })
        const lotsRaw = (x as { lots?: unknown })?.lots
        const lots: Array<{ code: string; qty: string; expiryDate?: string }> = []
        if (Array.isArray(lotsRaw))
          for (const [j, lot] of lotsRaw.entries()) {
            const xr = new InputReader(lot ?? {})
            const code = (xr.text('code', { required: true, max: 60 }) ?? '').trim()
            const qty = xr.text('qty', { required: true }) ?? ''
            if (qty && (!isDecimal(qty, QTY) || parse(qty, QTY) <= 0n)) xr.issues.push({ path: 'qty', message: __('sıfırdan büyük') })
            const expiryDate = xr.text('expiryDate', { pattern: DATE })
            for (const issue of xr.issues) lr.issues.push({ path: `lots.${j}.${issue.path}`, message: issue.message })
            lots.push({ code, qty, ...(expiryDate ? { expiryDate } : {}) })
          }
        const toLocationId = lr.text('toLocationId', { pattern: ID })
        const barcode = lr.text('barcode', { max: 120 })
        for (const issue of lr.issues) r.issues.push({ path: `lines.${i}.${issue.path}`, message: issue.message })
        return { lineId, qtyDone, ...(lots.length ? { lots } : {}), ...(toLocationId ? { toLocationId } : {}), ...(barcode ? { barcode } : {}) }
      })
  }
  r.done()
  return { id, ...(lines ? { lines } : {}), ...(date ? { date } : {}), ...document }
}

interface PutawayItem {
  readonly variantId: string
  readonly uomCode: string
  /** Stok biriminde */
  readonly qty: bigint
  readonly finalLocationId: string
  /** Ara lokasyona giren lotlar */
  readonly parts: readonly StagedPart[]
}

const FOLLOW_UP = translated({
  inspect: { title: 'Kontrol', note: 'kontrolü' },
  putaway: { title: 'Yerleştirme', note: 'yerleştirmesi' },
  transit: { title: 'Teslim alma', note: 'teslim alma' },
} as const)

/** Kabul, kontrol alanındaki ya da yoldaki mal için iç transfer açar; mal emre ayrılır, rafa konana kadar satılamaz. */
async function openPutaway(deps: StockDeps, ctx: Ctx, w: WarehouseRow, origin: TransferRow, stage: keyof typeof FOLLOW_UP, from: LocationRow, items: readonly PutawayItem[]): Promise<TransferRow> {
  const to = stage === 'inspect' ? (await stagingOf(deps, ctx, w, 'inspection')).id : stage === 'transit' ? origin.to_location_id : w.stock_location_id
  const row = await createTransfer(
    deps,
    ctx,
    {
      type: 'internal',
      warehouseId: w.id,
      fromLocationId: from.id,
      toLocationId: to,
      ...(origin.owner_id ? { ownerId: origin.owner_id } : {}),
      // Aracı ve sürücüyü karşı depo da görür; isteyen sevk emrinin bağı korunur.
      ...(stage === 'transit'
        ? {
            carrier: origin.carrier,
            vehiclePlate: origin.vehicle_plate,
            trailerPlate: origin.trailer_plate,
            driverName: origin.driver_name,
            ...(origin.source_type ? { source: { type: origin.source_type, id: origin.source_id, no: origin.source_no } } : {}),
          }
        : {}),
      scheduledDate: stage === 'transit' && origin.scheduled_date > today(ctx) ? origin.scheduled_date : today(ctx),
      notes: `${origin.number} ${FOLLOW_UP[stage].note}`,
      lines: items.map((i) => ({ variantId: i.variantId, uomCode: i.uomCode, qty: format(i.qty, QTY), toLocationId: stage === 'inspect' ? to : i.finalLocationId })),
    },
    { stage, originTransferId: origin.id, lineExtras: items.map((i) => ({ final_location_id: i.finalLocationId })) }
  )
  const lines = await deps.t.transferLines.find({ transfer_id: row.id }, { orderBy: [['sequence', 'asc']] })
  for (const [i, item] of items.entries()) await reserveParts(deps, ctx, row, lines[i]!, item.parts)
  const opened = await setStatus(deps, ctx, row, 'ready')
  await ctx.activity.note(TRANSFER_RESOURCE, origin.id, sourceText('{stage} emri {number} açıldı.', { stage: FOLLOW_UP[stage].title, number: opened.number }))
  return opened
}

/** Doğrulamada seçilen raf: emrin hedef lokasyonunun altında bir stok lokasyonu. */
function targetOf(all: Map<string, LocationRow>, t: TransferRow, line: TransferLineRow, chosen: string | undefined): LocationRow {
  if (!chosen || chosen === line.to_location_id) return all.get(line.to_location_id)!
  const [l, root] = [all.get(chosen), all.get(t.to_location_id)!]
  if (!l || !isStock(root) || (l.id !== root.id && !l.path.startsWith(`${root.path}/`)))
    throw invalid([{ path: `lines.${line.sequence - 1}.toLocationId`, message: __('{path} altında bir lokasyon seçin', { path: root.path }) }])
  if (l.id === line.from_location_id) throw invalid([{ path: `lines.${line.sequence - 1}.toLocationId`, message: __('kaynak ve hedef aynı olamaz') }])
  return l
}

/** Adımlı sevkte sıradaki iş bitmeden mal yola çıkmaz. */
function assertStage(t: TransferRow) {
  if (t.type !== 'delivery' || t.steps === 1) return
  if (!isPicked(t)) throw new ConflictError(__('{number} henüz toplanmadı; önce malı sevk alanına toplayın.', { number: t.number }))
  if (t.steps === 3 && t.stage !== 'packed') throw new ConflictError(__('{number} henüz paketlenmedi; toplanan malın tamamını kolileyin.', { number: t.number }))
}

/**
 * Emri doğrular: hareketleri yazar, olayları yayımlar, kısmi ise backorder açar (kabul 3).
 * Çıkışta lot verilmemişse eldeki lotlar SKT'ye, sonra eskiye göre seçilir. `staged` depo ekibinin doğrulamasıdır: deponun
 * adımları uygulanır. Başka modülün tamamladığı emir (mağaza kasası, fason) adımları atlar.
 */
export async function validateTransfer(
  deps: StockDeps,
  ctx: Ctx,
  input: { id: string; lines?: readonly ValidateLineInput[]; date?: string; documentNo?: string; documentDate?: string; reserveFor?: SourceRef; allowNegative?: boolean; staged?: boolean }
): Promise<{ transfer: TransferRow; backorder: TransferRow | null }> {
  const t = await load(deps, input.id, true)
  assertAction('validate', t, __('doğrulanamaz'))
  const loaded = await loadSettings(deps)
  const s = input.allowNegative ? { ...loaded, negative_stock: 1 } : loaded
  const all = await locationMap(deps)
  const date = input.date ?? today(ctx)
  const lines = await deps.t.transferLines.find({ transfer_id: t.id }, { orderBy: [['sequence', 'asc']] })
  const picked = isPicked(t)
  if (input.staged) assertStage(t)
  // Toplanmış emirde sevk edilen, sevk alanındaki miktardır.
  if (picked && input.lines?.some((v) => lines.some((l) => l.id === v.lineId && parse(v.qtyDone, QTY) !== parse(l.qty_picked, QTY))))
    throw invalid([{ path: 'lines', message: __('sevk miktarı toplanan miktardan farklı; toplamayı geri alıp yeniden toplayın') }])
  const given = picked ? lines.map((l): ValidateLineInput => ({ lineId: l.id, qtyDone: l.qty_picked })) : input.lines
  const byId = new Map(given?.map((l) => [l.lineId, l]))
  const w = (await deps.t.warehouses.findOne({ id: t.warehouse_id }))!
  const leaving = input.staged === true && t.type === 'internal' && t.steps === 2 && !t.stage
  const arrivalAt = leaving ? (await deps.t.warehouses.findOne({ id: all.get(t.to_location_id)!.warehouse_id! }))! : w
  const parked = leaving ? await stagingOf(deps, ctx, arrivalAt, 'in_transit') : input.staged && t.type === 'receipt' && t.steps > 1 ? await stagingOf(deps, ctx, w, 'input') : null
  if (parked) all.set(parked.id, parked)
  const shipFrom = picked ? await stagingOf(deps, ctx, w, 'output') : null
  if (t.type === 'delivery')
    await ctx.extensions.require(CanShip, {
      transferId: t.id,
      transferNo: t.number,
      warehouseId: t.warehouse_id,
      sourceType: t.source_type,
      sourceId: t.source_id,
      partnerId: t.partner_id,
      ...(t.owner_id ? { ownerId: t.owner_id } : {}),
      lines: await Promise.all(
        lines.map(async (l) => {
          const qty = given ? (byId.get(l.id)?.qtyDone ?? '0') : format(parse(l.qty_demand, QTY) - parse(l.qty_done, QTY), QTY)
          return { variantId: l.variant_id, qty, stockQty: await inStock(deps, l, parse(qty, QTY)) }
        })
      ),
    })
  for (const id of byId.keys()) if (!lines.some((l) => l.id === id)) throw invalid([{ path: 'lines', message: __('emirde olmayan satır') }])
  // Kendi rezervasyonları çözülür; rezerve edilen quants önce kullanılır.
  const own = new Map<string, Set<string>>()
  const held = new Map<string, ReservationRow[]>()
  for (const l of lines) {
    const rows = await release(deps, ctx, { transfer_line_id: l.id }, 'consumed')
    held.set(l.id, rows)
    own.set(l.id, new Set(rows.map(quantKey)))
  }
  const taken = new Map<string, bigint>()
  const posted: PostedMove[] = []
  const doneLines: Array<{ line: TransferLineRow; done: bigint; stockDone: bigint; product: StockProduct; target: LocationRow; lots: Map<string, bigint> }> = []
  const putaway: PutawayItem[] = []
  for (const line of lines) {
    const v = byId.get(line.id)
    const remaining = parse(line.qty_demand, QTY) - parse(line.qty_done, QTY)
    const done = given ? (v ? parse(v.qtyDone, QTY) : 0n) : remaining
    if (done > remaining) throw invalid([{ path: `lines.${line.sequence - 1}.qtyDone`, message: __('en çok {QTY}', { QTY: format(remaining, QTY) }) }])
    const product = (await deps.catalog.product(line.variant_id))!
    const from = shipFrom ?? all.get(line.from_location_id)!
    const target = targetOf(all, t, line, v?.toLocationId)
    const to = parked && (leaving || !isHeld(target)) ? parked : target
    const incoming = !isStock(from)
    const plan = lotPlan(product, line, v, done, incoming)
    const lotTotals = new Map<string, bigint>()
    const base = {
      variantId: line.variant_id,
      productLabel: `${product.code} ${product.name}`,
      to,
      ownerId: t.owner_id,
      date,
      transferId: t.id,
      transferLineId: line.id,
      reason: t.number,
      ...(line.unit_cost ? { unitCost: parse(line.unit_cost, COST) } : {}),
    }
    if (done === 0n) continue
    const before = posted.length
    if (target.id !== line.to_location_id) await deps.t.transferLines.update({ id: line.id }, { to_location_id: target.id })
    const stockDone = await toStock(deps, line, done, product.uomCode)
    if (incoming) {
      const parts = plan.length ? plan : [{ code: '', qty: format(stockDone, QTY) }]
      for (const p of parts) {
        const lot = p.code ? await lotFor(deps, ctx, line.variant_id, p.code, product.tracking === 'serial', (p as { expiryDate?: string }).expiryDate) : null
        const qty = parse(p.qty, QTY)
        posted.push(await postMove(deps, ctx, s, { ...base, qty, from, lot }))
        if (lot) lotTotals.set(lot.code, (lotTotals.get(lot.code) ?? 0n) + qty)
      }
    } else {
      const { choices, left } = await chooseQuants(deps, ctx, s, all, { product, from, ownerId: t.owner_id, qty: stockDone, plan, preferred: own.get(line.id)!, onlyPreferred: picked || isStaged(t) })
      for (const c of choices) {
        posted.push(await postMove(deps, ctx, s, { ...base, qty: c.qty, from: c.from, lot: c.lot }))
        const key = `${line.id}|${quantKey({ location_id: c.from.id, lot_id: c.lot?.id ?? null })}`
        taken.set(key, (taken.get(key) ?? 0n) + c.qty)
        if (c.lot) lotTotals.set(c.lot.code, (lotTotals.get(c.lot.code) ?? 0n) + c.qty)
      }
      // Negatif stok kapalıysa postMove reddeder (iş kuralı 3).
      if (left > 0n) posted.push(await postMove(deps, ctx, s, { ...base, qty: left, from, lot: null }))
    }
    if (to.id === parked?.id || t.stage === 'inspect')
      putaway.push({ variantId: line.variant_id, uomCode: product.uomCode, qty: stockDone, finalLocationId: t.stage === 'inspect' ? (line.final_location_id ?? w.stock_location_id) : target.id === parked?.id ? w.stock_location_id : target.id,
        parts: posted.slice(before).map((p) => ({ locationId: p.move.to_location_id, lotId: p.move.lot_id, qty: parse(p.move.qty, QTY) })) })
    await deps.t.transferLines.update({ id: line.id }, { qty_done: format(parse(line.qty_done, QTY) + done, QTY) })
    doneLines.push({ line, done, stockDone, product, target, lots: lotTotals })
  }
  if (!doneLines.length) throw invalid([{ path: 'lines', message: __('en az bir satırda yapılan miktar girin') }])

  const done = await setStatus(deps, ctx, t, 'done', { done_date: date, ...(input.documentNo ? { document_no: input.documentNo } : {}), ...(input.documentDate ? { document_date: input.documentDate } : {}) })
  // Kısmi: kalan miktar için backorder (kabul 3).
  let backorder: TransferRow | null = null
  const rest = lines
    .map((l) => {
      const d = doneLines.find((x) => x.line.id === l.id)?.done ?? 0n
      return { l, left: parse(l.qty_demand, QTY) - parse(l.qty_done, QTY) - d }
    })
    .filter((x) => x.left > 0n)
  if (rest.length) {
    backorder = await createTransfer(
      deps,
      ctx,
      {
        type: t.type,
        warehouseId: t.warehouse_id,
        fromLocationId: t.from_location_id,
        toLocationId: t.to_location_id,
        ...(t.partner_id ? { partnerId: t.partner_id } : {}),
        ...(t.owner_id ? { ownerId: t.owner_id } : {}),
        deliveryAddress: t.delivery_address,
        scheduledDate: t.scheduled_date,
        ...(t.source_type ? { source: { type: t.source_type, id: t.source_id, no: t.source_no } } : {}),
        notes: t.notes,
        lines: rest.map(({ l, left }) => ({
          variantId: l.variant_id,
          uomCode: l.uom_code,
          qty: format(left, QTY),
          fromLocationId: l.from_location_id,
          toLocationId: l.to_location_id,
          ...(l.source_line_id ? { sourceLineId: l.source_line_id } : {}),
          ...(l.unit_cost ? { unitCost: l.unit_cost } : {}),
        })),
      },
      {
        backorderOfId: t.id,
        ...(picked ? {} : { stage: t.stage, originTransferId: t.origin_transfer_id }),
        lineExtras: rest.map(({ l }) => ({ return_of_line_id: l.return_of_line_id, final_location_id: l.final_location_id })),
      }
    )
    if (isStaged(t)) {
      // Ara lokasyonda kalan, emrin kendi malıdır; aynı lotlar yeni emre ayrılır.
      const fresh = await deps.t.transferLines.find({ transfer_id: backorder.id }, { orderBy: [['sequence', 'asc']] })
      for (const [i, { l }] of rest.entries())
        await reserveParts(deps, ctx, backorder, fresh[i]!, held.get(l.id)!.map((h) => ({ locationId: h.location_id, lotId: h.lot_id, qty: parse(h.qty, QTY) - (taken.get(`${l.id}|${quantKey(h)}`) ?? 0n) })))
    }
    backorder = await setStatus(deps, ctx, backorder, isStaged(t) ? 'ready' : await reserveLines(deps, ctx, s, backorder))
    await ctx.activity.note(TRANSFER_RESOURCE, t.id, sourceText('Kalan miktar için {number} açıldı.', { number: backorder.number }))
  }

  const payload = {
    transferId: t.id,
    transferNo: t.number,
    warehouseId: t.warehouse_id,
    sourceType: t.source_type,
    sourceId: t.source_id,
    sourceNo: t.source_no,
    partnerId: t.partner_id,
    ...(t.owner_id ? { ownerId: t.owner_id } : {}),
    doneDate: date,
    carrier: t.carrier,
    vehiclePlate: t.vehicle_plate,
    trailerPlate: t.trailer_plate,
    driverName: t.driver_name,
    lines: doneLines.map((d) => ({
      lineId: d.line.id,
      sourceLineId: d.line.source_line_id,
      variantId: d.line.variant_id,
      qty: format(d.done, QTY),
      uomCode: d.line.uom_code,
      stockQty: format(d.stockDone, QTY),
      ...(d.target.usage === 'quarantine' ? { quarantined: true } : {}),
      lots: [...d.lots].map(([code, qty]) => ({ code, qty: format(qty, QTY) })),
    })),
  }
  if (t.type === 'delivery') ctx.publish(DeliveryDoneV1, payload)
  else if (t.type === 'receipt') ctx.publish(ReceiptDoneV1, payload)
  else if (t.type === 'return_in') ctx.publish(ReturnReceivedV1, payload)
  else if (t.type === 'return_out') ctx.publish(ReturnShippedV1, payload)
  const entries = posted.flatMap((p) => p.valuations)
  if (entries.length)
    ctx.publish(ValuationPostedV1, {
      transferId: t.id,
      documentNo: t.number,
      ...(t.source_type ? { sourceType: t.source_type } : {}),
      date,
      currencyCode: await deps.catalog.currencyCode(),
      entries: entries.map((v) => ({ valuationId: v.id, moveId: v.move_id, variantId: v.variant_id, qty: v.qty, value: v.value, accountRole: v.account_role })),
    })
  if (putaway.length && leaving) {
    const arrival = await openPutaway(deps, ctx, arrivalAt, t, 'transit', parked!, putaway)
    await goodsOnTheWay(deps, ctx, arrival, w.name)
  } else if (putaway.length) {
    const inspecting = !!parked && t.steps === 3
    await openPutaway(deps, ctx, w, t.origin_transfer_id ? await load(deps, t.origin_transfer_id) : t, inspecting ? 'inspect' : 'putaway', parked ?? all.get(t.to_location_id)!, putaway)
  }
  // Depolar arası transferde mal hedef depoya girer: bekleyen emirler orada hazır olur.
  const arrived = posted.map((p) => all.get(p.move.to_location_id)!).filter(isStock)
  for (const warehouseId of new Set(arrived.map((l) => l.warehouse_id ?? t.warehouse_id)))
    await promoteWaiting(deps, ctx, s, warehouseId, input.reserveFor ?? (t.source_type ? { type: t.source_type, id: t.source_id } : undefined))
  const out = posted.filter((p) => isStock(all.get(p.move.from_location_id)!)).map((p) => p.move.variant_id)
  if (out.length && !t.owner_id) await lowStockCheck(deps, ctx, t, out)
  return { transfer: done, backorder }
}

const idOnly = (input: unknown) => {
  const r = new InputReader(input)
  const id = r.text('id', { required: true, pattern: ID }) ?? ''
  r.done()
  return { id }
}

export function transferQueryHandlers(deps: StockDeps) {
  const readFilter = (r: InputReader): TransferFilter => {
    const types = r.list('types') as TransferType[]
    if (types.some((t) => !TRANSFER_TYPES.includes(t))) r.issues.push({ path: 'types', message: __('geçersiz tür') })
    const status = r.text('status') as TransferStatus | undefined
    if (status && !STATUSES.includes(status)) r.issues.push({ path: 'status', message: __('geçersiz durum') })
    const warehouseId = r.text('warehouseId', { pattern: ID })
    const partnerId = r.text('partnerId', { pattern: ID })
    const openOnly = r.bool('openOnly')
    const lateBefore = r.text('lateBefore', { pattern: DATE })
    return { ...(openOnly ? { openOnly } : {}), ...(lateBefore ? { lateBefore } : {}), ...(types.length ? { types } : {}), ...(status ? { status } : {}), ...(warehouseId ? { warehouseId } : {}), ...(partnerId ? { partnerId } : {}) }
  }
  const matching = (f: TransferFilter): TableFilter<TransferRow> => ({
    ...(f.openOnly || f.lateBefore ? { status: { in: OPEN } } : {}),
    ...(f.lateBefore ? { scheduled_date: { before: f.lateBefore } } : {}),
    ...(f.status ? { status: f.status } : {}),
    ...(f.warehouseId ? { warehouse_id: f.warehouseId } : {}),
    ...(f.partnerId ? { partner_id: f.partnerId } : {}),
    ...(f.types ? { type: { in: f.types } } : {}),
  })
  const BY_DATE = [
    ['scheduled_date', 'desc'],
    ['number', 'desc'],
  ] as const
  const summaries = async (rows: readonly TransferRow[]): Promise<TransferSummaryDto[]> => {
    const all = await locationMap(deps)
    return Promise.all(
      rows.map(async (t) => ({
      id: t.id,
      number: t.number,
      type: t.type,
      status: t.status,
      warehouseId: t.warehouse_id,
      fromLocationPath: all.get(t.from_location_id)?.path ?? '',
      toLocationPath: all.get(t.to_location_id)?.path ?? '',
      scheduledDate: t.scheduled_date,
      doneDate: t.done_date,
      sourceNo: t.source_no,
      partnerId: t.partner_id,
      ownerId: t.owner_id,
      stage: t.stage,
      steps: t.steps,
      documentNo: t.document_no,
      lineCount: await deps.t.transferLines.count({ transfer_id: t.id }),
    }))
  )
  }
  const list: QueryHandlerRegistration<TransferFilter, TransferSummaryDto[]> = {
    query: ListTransfers,
    access: TRANSFER.read,
    validate(input) {
      const r = new InputReader(input)
      const value = readFilter(r)
      r.done()
      return value
    },
    async handle(input) {
      return summaries(await deps.t.transfers.select({ where: matching(input), orderBy: BY_DATE }))
    },
  }
  const page: QueryHandlerRegistration<TransferFilter & { grid: PageRequest }, PageResult<TransferSummaryDto>> = {
    query: PageTransfers,
    access: TRANSFER.read,
    validate(input) {
      const r = new InputReader(input)
      const value = { ...readFilter(r), grid: readPageRequest(r) }
      r.done()
      return value
    },
    async handle(input, ctx) {
      const query = {
        where: matching(input),
        orderBy: BY_DATE,
        views: { mine: async () => [{ id: { in: await ctx.activity.openedByMe(TRANSFER_RESOURCE) } }], open: [{ status: { in: OPEN } }] },
      }
      const found = await tablePage<TransferRow>(deps.t.transfers, query, input.grid, { number: 'number', sourceNo: 'source_no', documentNo: 'document_no', partnerId: 'partner_id' })
      return { ...found, rows: await summaries(found.rows) }
    },
  }
  const get: QueryHandlerRegistration<{ id: string }, TransferDto> = {
    query: GetTransfer,
    access: TRANSFER.read,
    validate: idOnly,
    handle: async (input) => toDto(deps, await load(deps, input.id)),
  }
  const bySource: QueryHandlerRegistration<{ type: string; id: string }, TransferDto[]> = {
    query: ListTransfersBySource,
    access: TRANSFER.read,
    validate(input) {
      const r = new InputReader(input)
      const type = r.text('type', { required: true, max: 60 }) ?? ''
      const id = r.text('id', { required: true, max: 64 }) ?? ''
      r.done()
      return { type, id }
    },
    async handle(input) {
      const all = await locationMap(deps)
      const rows = await deps.t.transfers.find({ source_type: input.type, source_id: input.id }, { orderBy: [['created_at', 'asc']] })
      return Promise.all(rows.map((t) => toDto(deps, t, all)))
    },
  }
  return [list, page, get, bySource]
}

export function transferCommandHandlers(deps: StockDeps) {
  const create: CommandHandlerRegistration<TransferInput, TransferDto> = {
    command: CreateTransfer,
    access: TRANSFER.create,
    validate: readTransferInput,
    handle: async (input, ctx) => toDto(deps, await createTransfer(deps, ctx, input)),
  }

  const update: CommandHandlerRegistration<Omit<TransferInput, 'type' | 'warehouseId'> & { id: string; version: number }, TransferDto> = {
    command: UpdateTransfer,
    access: TRANSFER.update,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const header = readHeader(r)
      const source = readSource(input, r)
      const lines = readLines(r, input)
      r.done()
      return { id, version, ...header, ...source, lines }
    },
    async handle(input, ctx) {
      const t = await load(deps, input.id, true)
      assertAction('update', t, __('yalnızca taslak düzenlenir'))
      await assertOwner(deps, input.ownerId)
      const all = await locationMap(deps)
      const resolved = await resolve(deps, all, t.type, t.warehouse_id, input)
      await applyReceiptDestination(deps, ctx, all, t.type, { warehouseId: t.warehouse_id, partnerId: input.partnerId ?? null, ownerId: input.ownerId ?? null, sourceType: input.source?.type ?? t.source_type }, resolved)
      const patch = {
        ...headerColumns(input),
        from_location_id: resolved.from.id,
        to_location_id: resolved.to.id,
        ...(t.type === 'internal' ? { steps: await internalSteps(deps, resolved.to, t.warehouse_id) } : {}),
        ...(input.source ? { source_type: input.source.type, source_id: input.source.id, source_no: input.source.no ?? '' } : {}),
        updated_at: ctx.now().toISOString(),
      }
      await deps.t.transfers.updateVersioned({ id: t.id }, input.version, patch)
      await writeLines(deps, ctx, t.id, resolved.lines, await lineLinks(deps, t, input.lines))
      ctx.audit.resource(TRANSFER_RESOURCE, t.id)
      return toDto(deps, await load(deps, t.id), all)
    },
  }

  const transport: CommandHandlerRegistration<Pick<TransferInput, (typeof TRANSPORT_TEXT)[number]> & { id: string; version: number }, TransferDto> = {
    command: UpdateTransport,
    access: TRANSFER.update,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const texts = Object.fromEntries(TRANSPORT_TEXT.map((k) => [k, r.text(k, { max: 120 }) ?? '']))
      checkTransport(r, texts)
      r.done()
      return { id, version, ...texts }
    },
    async handle(input, ctx) {
      const t = await load(deps, input.id, true)
      if (t.status === 'cancelled') throw new ConflictError(__('İptal edilmiş transferin taşıma bilgisi değişmez.'))
      await deps.t.transfers.updateVersioned({ id: t.id }, input.version, { ...transportColumns(input), updated_at: ctx.now().toISOString() })
      // Sürücünün TCKN'si ve taşıyıcının vergi numarası denetim kaydına yazılmaz.
      ctx.audit.resource(TRANSFER_RESOURCE, t.id)
      return toDto(deps, await load(deps, t.id), await locationMap(deps))
    },
  }

  const document: CommandHandlerRegistration<{ id: string; version: number; documentNo: string; documentDate?: string }, TransferDto> = {
    command: SetTransferDocument,
    access: TRANSFER.update,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const version = r.int('version', { required: true, min: 1 }) ?? 0
      const { documentNo = '', ...rest } = readDocument(r)
      r.done()
      return { id, version, documentNo, ...rest }
    },
    async handle(input, ctx) {
      const t = await load(deps, input.id, true)
      if (t.status === 'cancelled' || (t.type !== 'receipt' && t.type !== 'return_in')) throw new ConflictError(__('İrsaliye bilgisi yalnızca mal kabulde ve müşteri iadesinde yazılır.'))
      await deps.t.transfers.updateVersioned({ id: t.id }, input.version, { document_no: input.documentNo, document_date: input.documentDate ?? null, updated_at: ctx.now().toISOString() })
      ctx.audit.resource(TRANSFER_RESOURCE, t.id, { documentNo: { before: t.document_no, after: input.documentNo } })
      return toDto(deps, await load(deps, t.id))
    },
  }

  const confirm: CommandHandlerRegistration<{ id: string }, TransferDto> = {
    command: ConfirmTransfer,
    access: TRANSFER.confirm,
    validate: idOnly,
    async handle(input, ctx) {
      const t = await load(deps, input.id, true)
      assertAction('confirm', t, 'onaylanamaz')
      const s = await loadSettings(deps)
      return toDto(deps, await setStatus(deps, ctx, t, await reserveLines(deps, ctx, s, t)))
    },
  }

  const check: CommandHandlerRegistration<{ id: string }, TransferDto> = {
    command: CheckTransferAvailability,
    access: TRANSFER.confirm,
    validate: idOnly,
    async handle(input, ctx) {
      const t = await load(deps, input.id, true)
      assertAction('check', t, 'stok denetlenmez')
      if (isPicked(t)) throw new ConflictError(__('{number} toplanmış; malı sevk alanında ayrılmış durumda.', { number: t.number }))
      const s = await loadSettings(deps)
      const status = await reserveLines(deps, ctx, s, t)
      return toDto(deps, status === t.status ? t : await setStatus(deps, ctx, t, status))
    },
  }

  const validate: CommandHandlerRegistration<{ readonly id: string; readonly lines?: readonly ValidateLineInput[]; readonly date?: string; readonly documentNo?: string; readonly documentDate?: string }, ValidateTransferResult> = {
    command: ValidateTransfer,
    access: TRANSFER.validate,
    validate: readValidate,
    async handle(input, ctx) {
      const t = await load(deps, input.id)
      // Toplanmış malın barkodu toplarken okutulmuştur.
      if (!isPicked(t) && canDo('validate', t.status) && (await loadSettings(deps)).barcode_required === 1) {
        assertStage(t)
        await requireScans(deps, await deps.t.transferLines.find({ transfer_id: t.id }, { orderBy: [['sequence', 'asc']] }), input.lines)
      }
      const r = await validateTransfer(deps, ctx, { ...input, staged: true })
      const all = await locationMap(deps)
      return { transfer: await toDto(deps, r.transfer, all), backorder: r.backorder ? await toDto(deps, r.backorder, all) : null }
    },
  }

  const cancel: CommandHandlerRegistration<{ id: string }, TransferDto> = {
    command: CancelTransfer,
    access: TRANSFER.cancel,
    validate: idOnly,
    async handle(input, ctx) {
      const t = await load(deps, input.id, true)
      assertAction('cancel', t, __('iptal edilemez; tamamlanmış emir için iade belgesi açın'))
      if (t.stage === 'transit') throw new ConflictError(__('{number} yoldaki maldır; iptal edilmez. Gelmeyen malı gönderen depoya geri yazın ya da kayıp olarak kapatın.', { number: t.number }))
      await releaseTransfer(deps, ctx, t)
      const done = await setStatus(deps, ctx, t, 'cancelled')
      ctx.publish(TransferCancelledV1, { transferId: t.id, transferNo: t.number, type: t.type, sourceType: t.source_type, sourceId: t.source_id })
      return toDto(deps, done)
    },
  }

  const ret: CommandHandlerRegistration<{ readonly id: string; readonly lines?: ReadonlyArray<{ readonly lineId: string; readonly qty: string }> }, TransferDto> = {
    command: ReturnTransfer,
    access: TRANSFER.create,
    validate(input) {
      const r = new InputReader(input)
      const id = r.text('id', { required: true, pattern: ID }) ?? ''
      const raw = (input as { lines?: unknown })?.lines
      const lines = Array.isArray(raw)
        ? raw.map((x, i) => {
            const lr = new InputReader(x ?? {})
            const lineId = lr.text('lineId', { required: true, pattern: ID }) ?? ''
            const qty = lr.text('qty', { required: true }) ?? ''
            if (qty && (!isDecimal(qty, QTY) || parse(qty, QTY) <= 0n)) lr.issues.push({ path: 'qty', message: __('sıfırdan büyük') })
            for (const issue of lr.issues) r.issues.push({ path: `lines.${i}.${issue.path}`, message: issue.message })
            return { lineId, qty }
          })
        : undefined
      r.done()
      return { id, ...(lines ? { lines } : {}) }
    },
    async handle(input, ctx) {
      const t = await load(deps, input.id)
      assertAction('return', t, __('iade belgesi yalnızca tamamlanmış emirden açılır'))
      if (isProduction(t.type)) throw new ConflictError(__('{number} iş emrinin hareketidir; iade belgesi açılmaz.', { number: t.number }))
      if (isStaged(t)) throw new ConflictError(__('{number} depo içi yerleştirme emridir; iadeyi asıl emirden açın.', { number: t.number }))
      const onTheWay = (await deps.t.transfers.find({ origin_transfer_id: t.id, stage: 'transit' })).find((x) => x.status === 'ready' || x.status === 'waiting')
      if (onTheWay) throw new ConflictError(__('{number} malı henüz yolda. Önce {arrival} emrinde teslim alın ya da gönderen depoya geri yazın.', { number: t.number, arrival: onTheWay.number }))
      if ((await deps.t.locations.findOne({ id: t.to_location_id }))?.partner_id) throw new ConflictError(__('{number} fason sevkidir; kalan malzemeyi iş emrinden geri alın.', { number: t.number }))
      const lines = await deps.t.transferLines.find({ transfer_id: t.id }, { orderBy: [['sequence', 'asc']] })
      // Daha önce iade edilen (iptal olmayan iade belgeleri) düşülür.
      const returned = await returnedQty(deps, t.id)
      const wanted = new Map(input.lines?.map((l) => [l.lineId, parse(l.qty, QTY)]))
      const moves = await deps.t.moves.find({ transfer_id: t.id })
      const all = await locationMap(deps)
      const picked: Array<{ l: TransferLineRow; qty: bigint; cost: string | null; fromLocationId: string }> = []
      for (const l of lines) {
        const open = parse(l.qty_done, QTY) - (returned.get(l.id) ?? 0n)
        const qty = input.lines ? (wanted.get(l.id) ?? 0n) : open
        if (qty > open) throw invalid([{ path: 'lines', message: __('{sequence}. satırda en çok {QTY} iade edilebilir', { sequence: l.sequence, QTY: format(open, QTY) }) }])
        if (qty <= 0n) continue
        // İade girişi asıl çıkışın birim maliyetiyle değerlenir.
        const own = moves.filter((m) => m.transfer_line_id === l.id)
        const q = own.reduce((s, m) => s + parse(m.qty, QTY), 0n)
        const v = own.reduce((s, m) => s + parse(m.value, 2), 0n)
        const cost = q > 0n ? format(divRound(rescale(v, 2, COST + QTY), q), COST) : l.unit_cost
        // Mal girdiği yerden sonradan taşındıysa (karantinadan serbest bırakma, raf değişimi) emrin deposundan çıkar.
        const at = all.get(l.to_location_id)!
        const moved = isStock(at) && l.to_location_id !== t.to_location_id && (await availableAt(deps, all, l.variant_id, at, t.owner_id)) < (await toStock(deps, l, qty, (await deps.catalog.product(l.variant_id))?.uomCode ?? l.uom_code))
        picked.push({ l, qty, cost, fromLocationId: moved ? t.to_location_id : l.to_location_id })
      }
      if (!picked.length) throw new ConflictError(__('{number} için iade edilecek miktar kalmadı.', { number: t.number }))
      const type = RETURN_TYPE[t.type]
      const row = await createTransfer(
        deps,
        ctx,
        {
          type,
          // Depolar arası transferin iadesi malın bulunduğu depodan çıkar.
          warehouseId: type === 'internal' ? all.get(t.to_location_id)!.warehouse_id! : t.warehouse_id,
          fromLocationId: t.to_location_id,
          toLocationId: t.from_location_id,
          ...(t.partner_id ? { partnerId: t.partner_id } : {}),
          ...(t.owner_id ? { ownerId: t.owner_id } : {}),
          scheduledDate: today(ctx),
          ...(t.source_type ? { source: { type: t.source_type, id: t.source_id, no: t.source_no } } : {}),
          notes: `${t.number} iadesi`,
          lines: picked.map(({ l, qty, cost, fromLocationId }) => ({
            variantId: l.variant_id,
            uomCode: l.uom_code,
            qty: format(qty, QTY),
            fromLocationId,
            toLocationId: l.from_location_id,
            ...(l.source_line_id ? { sourceLineId: l.source_line_id } : {}),
            ...(cost ? { unitCost: cost } : {}),
          })),
        },
        { returnOfId: t.id, lineExtras: picked.map(({ l }) => ({ return_of_line_id: l.id })) }
      )
      return toDto(deps, row)
    },
  }

  return [create, update, transport, document, confirm, check, validate, cancel, ret]
}
