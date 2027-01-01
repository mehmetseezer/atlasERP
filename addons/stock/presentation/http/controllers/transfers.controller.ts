/**
 * Stok yönetimi · İşlemler: mal kabuller, sevkiyatlar, depo transferleri ve iadeler (liste ve
 * kayıt). Kayıt ekranı: taslakta başlık ve satırlar düzenlenir; hazırda yapılan miktar ve
 * lot/seri girilip doğrulanır.
 */
import { Quantity, __, amountText, translated } from '@atlas/kernel'
import { localDate, respond, pageGrid, pageRequest, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CancelTransfer,
  CheckTransferAvailability,
  ConfirmTransfer,
  CreateTransfer,
  GetStockSettings,
  GetTransfer,
  ListGoodsOwners,
  TransferPanel,
  ListLocations,
  ListPackages,
  ListStockProducts,
  ListWarehouses,
  RecordTransferPrint,
  ReturnTransfer,
  UpdateTransfer,
  UpdateTransport,
  ValidateTransfer,
  PageTransfers,
  type TransferDto,
  type TransferInput,
  type TransferLineInput,
  type TransferStatus,
  type TransferType,
  type ValidateLineInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import { ownerNames } from '../owners.ts'

export const KINDS = translated({
  receipts: { title: 'Mal kabuller', one: 'Mal kabul', fresh: 'Yeni mal kabul', types: ['receipt'], icon: 'ti ti-inbox' },
  deliveries: { title: 'Sevkiyatlar', one: 'Sevkiyat', fresh: 'Yeni sevkiyat', types: ['delivery'], icon: 'ti ti-truck-delivery' },
  internal: { title: 'Depo transferleri', one: 'Depo transferi', fresh: 'Yeni depo transferi', types: ['internal'], icon: 'ti ti-arrows-exchange' },
  returns: { title: 'İadeler', one: 'İade', fresh: 'Yeni iade', types: ['return_in', 'return_out'], icon: 'ti ti-arrow-back-up' },
  production: { title: 'Üretim hareketleri', one: 'Üretim hareketi', fresh: '', types: ['production_in', 'production_out'], icon: 'ti ti-building-factory' },
} as const satisfies Record<string, { title: string; one: string; fresh: string; types: readonly TransferType[]; icon: string }>)
export type Kind = keyof typeof KINDS
/** Elle açılabilen türler; üretim hareketi iş emrinden doğar */
export const MANUAL_KINDS: readonly Kind[] = (Object.keys(KINDS) as Kind[]).filter((kind) => kind !== 'production')

export const kindOf = (type: TransferType): Kind =>
  type === 'receipt' ? 'receipts' : type === 'delivery' ? 'deliveries' : type === 'internal' ? 'internal' : type === 'production_in' || type === 'production_out' ? 'production' : 'returns'

export const TYPE_LABEL: Record<TransferType, string> = translated({
  receipt: 'Mal kabul',
  delivery: 'Sevkiyat',
  internal: 'Depo transferi',
  return_in: 'Müşteri iadesi',
  return_out: 'Tedarikçiye iade',
  production_in: 'Üretim girişi',
  production_out: 'Üretime çıkış',
})
export const STATUS_BADGE: Record<TransferStatus, { text: string; variant: string }> = translated({
  draft: { text: 'Taslak', variant: 'neutral' },
  waiting: { text: 'Stok bekliyor', variant: 'warning' },
  ready: { text: 'Hazır', variant: 'primary' },
  done: { text: 'Tamamlandı', variant: 'success' },
  cancelled: { text: 'İptal', variant: 'danger' },
})
const STATUSES: readonly TransferStatus[] = ['draft', 'waiting', 'ready', 'done', 'cancelled']
const trDate = (iso: string | null) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)}.${iso.slice(0, 4)}` : '')


/** Hızlı süzgecin alanları */
const FIELDS = translated([
  { value: 'number', label: 'Numara' },
  { value: 'sourceNo', label: 'Kaynak belge' },
])
export function index(kind: Kind) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const k = KINDS[kind]
    const status = STATUSES.find((s) => s === ctx.query.status)
    const grid = pageRequest(ctx.query, FIELDS)
    const [page, canCreate] = await Promise.all([
      ctx.queries.ask(PageTransfers, { types: k.types, ...(status ? { status } : {}), grid }),
      ctx.can('stock.transfer.create'),
    ])
    const nameOf = await ownerNames(ctx, page.rows)
    return respond.view('stock::transfers/index', {
      k,
      status: status ?? '',
      canCreate: canCreate && MANUAL_KINDS.includes(kind),
      ...pageGrid(grid, page, FIELDS, (t) => ({
        ...t,
        typeLabel: TYPE_LABEL[t.type],
        ownerName: nameOf(t.ownerId),
        badge: STATUS_BADGE[t.status],
        scheduled: trDate(t.scheduledDate),
        done: trDate(t.doneDate),
      })),
      filters: [{ value: '', label: __('Tümü') }, ...STATUSES.map((s) => ({ value: s, label: STATUS_BADGE[s].text }))].map((f) => ({
        ...f,
        href: `${ctx.url(`${kind}.index`)}${f.value ? `?status=${f.value}` : ''}`,
        active: f.value === (status ?? ''),
      })),
      links: { create: MANUAL_KINDS.includes(kind) ? ctx.url(`${kind}.new`) : '', show: (id: string) => ctx.url('transfers.show', { id }) },
    })
  }
}

interface Header {
  type: string
  warehouseId: string
  ownerId: string
  fromLocationId: string
  toLocationId: string
  scheduledDate: string
  deliveryAddress: string
  carrier: string
  carrierTaxId: string
  vehiclePlate: string
  trailerPlate: string
  driverName: string
  driverNationalId: string
  notes: string
}
interface LineValues {
  variantId: string
  qty: string
  unitCost: string
}

const HEADER_KEYS = ['type', 'warehouseId', 'ownerId', 'fromLocationId', 'toLocationId', 'scheduledDate', 'deliveryAddress', 'carrier', 'carrierTaxId', 'vehiclePlate', 'trailerPlate', 'driverName', 'driverNationalId', 'notes'] as const
const readHeader = (ctx: HttpRequestContext): Header =>
  Object.fromEntries(HEADER_KEYS.map((k) => [k, str(ctx.body[k]).trim()])) as unknown as Header
const readLine = (ctx: HttpRequestContext): LineValues => ({
  variantId: str(ctx.body.variantId),
  qty: str(ctx.body.qty).trim().replace(',', '.'),
  unitCost: str(ctx.body.unitCost).trim().replace(',', '.'),
})
const lineInput = (v: LineValues): TransferLineInput => ({
  variantId: v.variantId,
  qty: v.qty,
  ...(v.unitCost ? { unitCost: v.unitCost } : {}),
})
const headerInput = (h: Header) => ({
  ...(h.ownerId ? { ownerId: h.ownerId } : {}),
  ...(h.fromLocationId ? { fromLocationId: h.fromLocationId } : {}),
  ...(h.toLocationId ? { toLocationId: h.toLocationId } : {}),
  scheduledDate: h.scheduledDate,
  deliveryAddress: h.deliveryAddress,
  carrier: h.carrier,
  carrierTaxId: h.carrierTaxId,
  vehiclePlate: h.vehiclePlate,
  trailerPlate: h.trailerPlate,
  driverName: h.driverName,
  driverNationalId: h.driverNationalId,
  notes: h.notes,
})
const asLineInput = (l: TransferDto['lines'][number]): TransferLineInput => ({
  variantId: l.variantId,
  qty: l.qtyDemand,
  uomCode: l.uomCode,
  fromLocationId: l.fromLocationId,
  toLocationId: l.toLocationId,
  ...(l.sourceLineId ? { sourceLineId: l.sourceLineId } : {}),
  ...(l.unitCost ? { unitCost: l.unitCost } : {}),
})

export interface PageExtra {
  failure?: FormFailure
  lineFailure?: FormFailure
  lineValues?: LineValues
  saved?: string
}

/** Emrin sıradaki depo işi: toplama, paketleme, sevk ya da rafa yerleştirme */
type Work = '' | 'pick' | 'pack' | 'ship' | 'putaway'
function workOf(doc: TransferDto): Work {
  if (doc.status !== 'ready' && doc.status !== 'waiting') return ''
  if (doc.stage === 'inspect' || doc.stage === 'putaway') return 'putaway'
  if (doc.type !== 'delivery' || doc.steps === 1) return ''
  if (doc.stage === '') return 'pick'
  return doc.steps === 3 && doc.stage === 'picked' ? 'pack' : 'ship'
}

/** Süreç çubuğu: adımlı sevkte toplama ve paketleme ayrı görünür. */
function progress(doc: TransferDto): Array<{ label: string; state: 'done' | 'current' | 'todo' }> {
  const work = workOf(doc)
  const stepped = doc.type === 'delivery' && doc.steps > 1
  const labels = stepped
    ? [__('Taslak'), doc.status === 'waiting' ? __('Stok bekliyor') : __('Toplama'), ...(doc.steps === 3 ? [__('Paketleme')] : []), __('Sevk'), __('Tamamlandı')]
    : [__('Taslak'), doc.status === 'waiting' ? __('Stok bekliyor') : doc.stage === 'inspect' ? __('Kontrol') : doc.stage === 'putaway' ? __('Yerleştirme') : __('Hazır'), __('Tamamlandı')]
  const at = doc.status === 'draft' ? 0 : doc.status === 'done' ? labels.length - 1 : work === 'pack' ? 2 : work === 'ship' ? labels.length - 2 : 1
  return labels.map((label, i) => ({ label, state: doc.status === 'cancelled' ? 'todo' : i < at ? 'done' : i === at ? 'current' : 'todo' }))
}

export async function page(ctx: HttpRequestContext, kind: Kind, doc: TransferDto | undefined, header: Header, extra: PageExtra, status?: number) {
  const k = KINDS[kind]
  const [warehouses, locations, products, can] = await Promise.all([
    ctx.queries.ask(ListWarehouses, { activeOnly: true }),
    ctx.queries.ask(ListLocations, {}),
    ctx.queries.ask(ListStockProducts, {}),
    Promise.all(['create', 'update', 'confirm', 'validate', 'cancel'].map((a) => ctx.can(`stock.transfer.${a}`))),
  ])
  const [canCreate, canUpdate, canConfirm, canValidate, canCancel] = can
  const work = doc ? workOf(doc) : ''
  const stepped = doc?.type === 'delivery' && doc.steps > 1
  const [settings, packages, origin] = await Promise.all([
    ctx.queries.ask(GetStockSettings, {}),
    doc && doc.steps === 3 && stepped ? ctx.queries.ask(ListPackages, { transferId: doc.id }) : [],
    doc?.originTransferId ? ctx.queries.ask(GetTransfer, { id: doc.originTransferId }) : null,
  ])
  const packed = new Map<string, Quantity>()
  for (const l of packages.flatMap((p) => p.lines)) {
    const q = Quantity.parse(l.qty, l.uomCode, 3)
    packed.set(l.transferLineId, packed.get(l.transferLineId)?.add(q) ?? q)
  }
  const s = doc?.status
  // Toplanmış sevkte miktar bellidir; satır girişi yalnızca toplama, kabul ve tek adımlı doğrulamadadır.
  const validating = !!doc && (s === 'ready' || s === 'waiting') && !!canValidate && work !== 'pack' && work !== 'ship'
  const editable = doc ? s === 'draft' && canUpdate : canCreate
  // e-İrsaliye eksik plaka ya da sürücüyle gönderilmez; bilgi sevkten sonra da tamamlanabilir.
  const transportOnly = !!doc && s !== 'draft' && s !== 'cancelled' && canUpdate
  const actions: Array<{ text: string; icon: string; form: string }> = []
  if (doc) {
    if (s === 'draft' && canConfirm) actions.push({ text: __('Onayla'), icon: 'ti ti-check', form: 'act-confirm' })
    if (s === 'waiting' && canConfirm) actions.push({ text: __('Stoku denetle'), icon: 'ti ti-refresh', form: 'act-check' })
    if (work === 'ship' && canValidate) actions.push({ text: __('Sevk et'), icon: 'ti ti-truck-delivery', form: 'act-validate' })
    if ((work === 'pack' || work === 'ship') && canValidate) actions.push({ text: __('Toplamayı geri al'), icon: 'ti ti-arrow-back-up', form: 'act-undo-pick' })
    if ((s === 'draft' || s === 'waiting' || s === 'ready') && canCancel) actions.push({ text: __('İptal et'), icon: 'ti ti-ban', form: 'act-cancel' })
    if (s === 'done' && canCreate && kind !== 'production') actions.push({ text: __('İade belgesi aç'), icon: 'ti ti-arrow-back-up', form: 'act-return' })
  }
  const [nameOf, owners] = await Promise.all([ownerNames(ctx, doc ? [doc] : []), editable && kind !== 'production' && (await ctx.can('stock.move.read')) ? ctx.queries.ask(ListGoodsOwners, {}) : []])
  // Pasif ya da görülemeyen cari, seçili kaldığı kayıtta listeden düşmez.
  const ownerOptions = [...owners.map((o) => ({ value: o.id, label: o.name })), ...(header.ownerId && !owners.some((o) => o.id === header.ownerId) ? [{ value: header.ownerId, label: nameOf(header.ownerId) }] : [])]
  const byId = new Map(locations.map((l) => [l.id, l]))
  const stockOptions = locations.filter((l) => l.warehouseId).map((l) => ({ value: l.id, label: l.path, sublabel: l.name }))
  const type = (doc?.type ?? header.type) as TransferType
  // Genişleme noktası stock.transfer-panel: e-İrsaliye, kalite muayenesi gibi başka modüllerin panelleri.
  const panels = doc ? await ctx.panels(TransferPanel, { transferId: doc.id, type: doc.type, status: doc.status }) : []
  return respond.view(
    'stock::transfers/form',
    {
      k,
      panels,
      kind,
      doc: doc ?? null,
      type,
      typeLabel: TYPE_LABEL[type] ?? '',
      header,
      editable,
      transportOnly,
      validating,
      work,
      stepped,
      packing: work === 'pack' && !!canValidate,
      packages: packages.map((p) => ({ ...p, content: p.lines.map((l) => `${l.variantCode}: ${amountText(l.qty, { min: 0, max: 3 })} ${l.uomCode}`).join(', ') })),
      canUnpack: !!canValidate && (s === 'ready' || s === 'waiting'),
      barcodeRequired: settings.barcodeRequired,
      submitText: work === 'pick' ? __('Topla') : work === 'putaway' ? (doc!.stage === 'inspect' ? __('Kontrolü tamamla') : __('Yerleştir')) : __('Doğrula'),
      incoming: type === 'receipt' || type === 'return_in' || type === 'production_in',
      badge: doc ? STATUS_BADGE[doc.status] : null,
      actions,
      steps: doc ? progress(doc) : [],
      lines: (doc?.lines ?? []).map((l) => ({
        ...l,
        from: byId.get(l.fromLocationId)?.path ?? '',
        to: byId.get(l.toLocationId)?.path ?? '',
        remaining: Quantity.parse(l.qtyDemand, l.uomCode, 3).subtract(Quantity.parse(l.qtyDone, l.uomCode, 3)).toDecimalString(),
        toPack: Quantity.parse(l.qtyPicked, l.uomCode, 3).subtract(packed.get(l.id) ?? Quantity.parse('0', l.uomCode, 3)).toDecimalString(),
        lotText: l.lots.map((x) => `${x.code}: ${amountText(x.qty, { min: 0, max: 3 })}`).join(', '),
      })),
      options: {
        types: k.types.map((t) => ({ value: t, label: TYPE_LABEL[t] })),
        warehouses: warehouses.map((w) => ({ value: w.id, label: w.name, sublabel: w.code })),
        stock: stockOptions,
        owners: ownerOptions,
        shelves: doc && work === 'putaway' ? stockOptions.filter((o) => o.value === doc.toLocationId || o.label.startsWith(`${doc.toLocationPath}/`)) : [],
        products: products.map((p) => ({ value: p.variantId, label: `${p.code} · ${p.name}`, sublabel: `${p.uomCode}${p.tracking === 'none' ? '' : p.tracking === 'lot' ? ' · lot takipli' : ' · seri takipli'}` })),
      },
      text: { scheduled: trDate(doc?.scheduledDate ?? null), done: trDate(doc?.doneDate ?? null) },
      ...extra,
      lv: extra.lineValues ?? { variantId: '', qty: '', unitCost: '' },
      links: {
        index: ctx.url(`${kind}.index`),
        action: doc ? ctx.url(transportOnly ? 'transfers.transport' : 'transfers.update', { id: doc.id }) : ctx.url(`${kind}.store`),
        lines: doc ? ctx.url('transfers.lines.store', { id: doc.id }) : '',
        removeLine: (lineId: string) => (doc ? ctx.url('transfers.lines.remove', { id: doc.id, lineId }) : ''),
        act: (a: string) => (doc ? ctx.url(`transfers.${a}`, { id: doc.id }) : ''),
        validate: doc ? ctx.url('transfers.validate', { id: doc.id }) : '',
        backorder: doc?.backorderOfId ? ctx.url('transfers.show', { id: doc.backorderOfId }) : '',
        returnOf: doc?.returnOfId ? ctx.url('transfers.show', { id: doc.returnOfId }) : '',
        scan: doc ? ctx.url('transfers.scan', { id: doc.id }) : '',
        packages: doc ? ctx.url('transfers.packages.store', { id: doc.id }) : '',
        unpack: (packageId: string) => (doc ? ctx.url('transfers.packages.remove', { id: doc.id, packageId }) : ''),
        origin: origin ? ctx.url('transfers.show', { id: origin.id }) : '',
        moves: doc ? `${ctx.url('moves.index')}?transferId=${doc.id}` : '',
        print: doc ? ctx.url('transfers.print', { id: doc.id }) : '',
      },
    },
    status
  )
}

export const headerOf = (d: TransferDto): Header => ({
  type: d.type,
  warehouseId: d.warehouseId,
  ownerId: d.ownerId ?? '',
  fromLocationId: d.fromLocationId,
  toLocationId: d.toLocationId,
  scheduledDate: d.scheduledDate,
  deliveryAddress: d.deliveryAddress,
  carrier: d.carrier,
  carrierTaxId: d.carrierTaxId,
  vehiclePlate: d.vehiclePlate,
  trailerPlate: d.trailerPlate,
  driverName: d.driverName,
  driverNationalId: d.driverNationalId,
  notes: d.notes,
})

export function create(kind: Kind) {
  return async (ctx: HttpRequestContext) => {
    const warehouses = await ctx.queries.ask(ListWarehouses, { activeOnly: true })
    const header = Object.fromEntries(HEADER_KEYS.map((k) => [k, ''])) as unknown as Header
    return page(ctx, kind, undefined, {
      ...header,
      type: KINDS[kind].types[0],
      warehouseId: warehouses.length === 1 ? warehouses[0]!.id : '',
      scheduledDate: localDate(new Date()),
    }, {})
  }
}

export function store(kind: Kind) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const header = readHeader(ctx)
    const line = readLine(ctx)
    const type = (KINDS[kind].types as readonly string[]).includes(header.type) ? header.type : KINDS[kind].types[0]
    try {
      const doc = await ctx.commands.dispatch(CreateTransfer, {
        type,
        warehouseId: header.warehouseId,
        ...headerInput(header),
        lines: [lineInput(line)],
      } as TransferInput)
      return respond.redirect(`${ctx.url('transfers.show', { id: doc.id })}?saved=1`)
    } catch (error) {
      const failure = formFailure(error)
      // İlk satırın hataları `lines.0.alan` yolunda gelir.
      const fields = Object.fromEntries(Object.entries(failure.fields).map(([k, v]) => [k.replace(/^lines\.0\./, ''), v]))
      return page(ctx, kind, undefined, { ...header, type }, { failure: { ...failure, fields }, lineValues: line }, 422)
    }
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await ctx.queries.ask(GetTransfer, { id: ctx.params.id! })
  return page(ctx, kindOf(doc.type), doc, headerOf(doc), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await ctx.queries.ask(GetTransfer, { id: ctx.params.id! })
  const header = { ...readHeader(ctx), type: doc.type, warehouseId: doc.warehouseId }
  try {
    await ctx.commands.dispatch(UpdateTransfer, {
      id: doc.id,
      version: Number(ctx.body.version) || doc.version,
      ...headerInput(header),
      lines: doc.lines.map(asLineInput),
    })
    return respond.redirect(`${ctx.url('transfers.show', { id: doc.id })}?saved=1`)
  } catch (error) {
    return page(ctx, kindOf(doc.type), doc, header, { failure: formFailure(error) }, 422)
  }
}

/** Onaylı ve tamamlanmış çıkışta yalnızca taşıma bilgisi değişir. */
export async function transport(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await ctx.queries.ask(GetTransfer, { id: ctx.params.id! })
  const { carrier, carrierTaxId, vehiclePlate, trailerPlate, driverName, driverNationalId } = readHeader(ctx)
  const given = { carrier, carrierTaxId, vehiclePlate, trailerPlate, driverName, driverNationalId }
  try {
    await ctx.commands.dispatch(UpdateTransport, { id: doc.id, version: Number(ctx.body.version) || doc.version, ...given })
    return respond.redirect(`${ctx.url('transfers.show', { id: doc.id })}?saved=1`)
  } catch (error) {
    return page(ctx, kindOf(doc.type), doc, { ...headerOf(doc), ...given }, { failure: formFailure(error) }, 422)
  }
}

async function saveLines(ctx: HttpRequestContext, doc: TransferDto, lines: TransferLineInput[]) {
  await ctx.commands.dispatch(UpdateTransfer, { id: doc.id, version: doc.version, ...headerInput(headerOf(doc)), lines })
}

export async function addLine(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await ctx.queries.ask(GetTransfer, { id: ctx.params.id! })
  const line = readLine(ctx)
  try {
    await saveLines(ctx, doc, [...doc.lines.map(asLineInput), lineInput(line)])
    return respond.redirect(ctx.url('transfers.show', { id: doc.id }))
  } catch (error) {
    const failure = formFailure(error)
    const prefix = `lines.${doc.lines.length}.`
    const fields = Object.fromEntries(Object.entries(failure.fields).filter(([k]) => k.startsWith(prefix)).map(([k, v]) => [k.slice(prefix.length), v]))
    return page(ctx, kindOf(doc.type), doc, headerOf(doc), { lineFailure: { ...failure, fields }, lineValues: line }, 422)
  }
}

export async function removeLine(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await ctx.queries.ask(GetTransfer, { id: ctx.params.id! })
  const rest = doc.lines.filter((l) => l.id !== ctx.params.lineId)
  try {
    await saveLines(ctx, doc, rest.map(asLineInput))
    return respond.redirect(ctx.url('transfers.show', { id: doc.id }))
  } catch (error) {
    return page(ctx, kindOf(doc.type), doc, headerOf(doc), { failure: formFailure(error) }, 422)
  }
}

/** "LOT1: 5, LOT2: 3" (lot) ya da "SN1, SN2" (seri); lot için isteğe bağlı SKT "LOT1: 5: 2027-06-30". */
export function parseLots(text: string, tracking: string): NonNullable<ValidateLineInput['lots']> {
  const parts = text.split(/[,\n;]/).map((p) => p.trim()).filter(Boolean)
  return parts.map((p) => {
    const [code = '', qty, expiryDate] = p.split(':').map((x) => x.trim())
    return {
      code,
      qty: tracking === 'serial' ? '1' : (qty || '').replace(',', '.'),
      ...(tracking !== 'serial' && expiryDate ? { expiryDate } : {}),
    }
  })
}

/** Satır hataları tabloda ayrı alan olarak gösterilmez; hangi satırda ne eksik olduğu mesajda yazılır. */
export function lineFailure(error: unknown, doc: TransferDto): FormFailure {
  const failure = formFailure(error)
  const named = Object.entries(failure.fields).flatMap(([path, message]) => {
    const line = doc.lines[Number(/^lines\.(\d+)\./.exec(path)?.[1] ?? NaN)]
    return line ? [message.startsWith(line.variantCode) ? message : `${line.variantCode}: ${message}`] : []
  })
  return named.length ? { ...failure, message: `${named.join('; ')}.` } : failure
}

/** Satır başına yapılan miktar, lot, hedef raf ve okutulan barkod (`qty_<satır>`, `lots_`, `to_`, `scan_`) */
export function readLines(ctx: HttpRequestContext, doc: TransferDto): ValidateLineInput[] {
  return doc.lines
    .filter((l) => Number(l.qtyDemand) > Number(l.qtyDone))
    .map((l) => {
      const lotText = str(ctx.body[`lots_${l.id}`])
      const toLocationId = str(ctx.body[`to_${l.id}`])
      const barcode = str(ctx.body[`scan_${l.id}`]).trim()
      return {
        lineId: l.id,
        qtyDone: str(ctx.body[`qty_${l.id}`]).trim().replace(',', '.') || '0',
        ...(lotText.trim() ? { lots: parseLots(lotText, l.tracking) } : {}),
        ...(toLocationId ? { toLocationId } : {}),
        ...(barcode ? { barcode } : {}),
      }
    })
}

export async function validate(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await ctx.queries.ask(GetTransfer, { id: ctx.params.id! })
  // Toplanmış sevkte sevk edilen, toplanan miktardır.
  const picked = doc.stage === 'picked' || doc.stage === 'packed'
  try {
    const r = await ctx.commands.dispatch(ValidateTransfer, picked ? { id: doc.id } : { id: doc.id, lines: readLines(ctx, doc) })
    return respond.redirect(`${ctx.url('transfers.show', { id: r.transfer.id })}?saved=1`)
  } catch (error) {
    return page(ctx, kindOf(doc.type), doc, headerOf(doc), { failure: lineFailure(error, doc) }, 422)
  }
}

export function act(command: 'confirm' | 'check' | 'cancel' | 'return') {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const doc = await ctx.queries.ask(GetTransfer, { id: ctx.params.id! })
    try {
      const out =
        command === 'confirm'
          ? await ctx.commands.dispatch(ConfirmTransfer, { id: doc.id })
          : command === 'check'
            ? await ctx.commands.dispatch(CheckTransferAvailability, { id: doc.id })
            : command === 'cancel'
              ? await ctx.commands.dispatch(CancelTransfer, { id: doc.id })
              : await ctx.commands.dispatch(ReturnTransfer, { id: doc.id })
      return respond.redirect(`${ctx.url('transfers.show', { id: out.id })}?saved=1`)
    } catch (error) {
      return page(ctx, kindOf(doc.type), doc, headerOf(doc), { failure: formFailure(error) }, 422)
    }
  }
}

/**
 * İrsaliye / transfer A4 çıktısı (Modül Kitapçığı 03 "Yazdırma"): şirket anteti şirket kartından,
 * taşıma bilgileri (e-İrsaliye alanları) belgeden gelir. Sayfa açıldığında etkinlik akışına "Yazdırıldı" düşer.
 */
export async function print(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await ctx.queries.ask(GetTransfer, { id: ctx.params.id! })
  const company = await ctx.commands.dispatch(RecordTransferPrint, { id: doc.id })
  const nameOf = await ownerNames(ctx, [doc])
  const shipping = doc.type === 'delivery' || doc.type === 'return_out'
  const fact = (label: string, value: string) => (value ? [{ label, value }] : [])
  return respond.view('stock::transfers/print', {
    doc,
    company,
    title: shipping ? __('Sevk irsaliyesi') : TYPE_LABEL[doc.type],
    companyFacts: [
      ...fact(__('Vergi dairesi / no'), `${company.taxOffice} ${company.taxNumber}`.trim()),
      ...fact(__('MERSİS no'), company.mersisNo),
      ...fact(__('Telefon'), company.phone),
      ...fact(__('E-posta'), company.email),
    ],
    docFacts: [
      { label: __('Belge no'), value: doc.number },
      { label: __('Planlanan tarih'), value: trDate(doc.scheduledDate) },
      ...fact(__('Sevk tarihi'), trDate(doc.doneDate)),
      ...fact(__('Kaynak belge'), doc.source?.no ?? ''),
      ...fact(__('Mal sahibi'), nameOf(doc.ownerId)),
      { label: __('Çıkış'), value: doc.fromLocationPath },
      { label: __('Varış'), value: doc.toLocationPath },
    ],
    transport: [
      ...fact(__('Teslimat adresi'), doc.deliveryAddress),
      ...fact(__('Taşıyıcı'), doc.carrier),
      ...fact(__('Taşıyıcı VKN/TCKN'), doc.carrierTaxId),
      ...fact(__('Araç plakası'), doc.vehiclePlate),
      ...fact(__('Dorse plakası'), doc.trailerPlate),
      ...fact(__('Sürücü'), doc.driverName),
      ...fact(__('Sürücü TCKN'), doc.driverNationalId),
    ],
    lines: doc.lines.map((l) => ({
      ...l,
      qty: doc.status === 'done' ? l.qtyDone : l.qtyDemand,
      lotText: l.lots.map((x) => (l.tracking === 'serial' ? x.code : `${x.code}: ${amountText(x.qty, { min: 0, max: 3 })}`)).join(', '),
    })),
    links: { back: ctx.url('transfers.show', { id: doc.id }) },
  })
}
