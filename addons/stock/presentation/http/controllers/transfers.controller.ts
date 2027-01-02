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
  GetTransferInsights,
  ListGoodsOwners,
  ListTransfers,
  ListTransfersBySource,
  ReturnFromTransit,
  SetTransferDocument,
  WriteOffTransit,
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
import { ownerNames, partnerNames } from '../owners.ts'
import { daysLate, dmy as trDate, isOpen, transferTodos } from '../signals.ts'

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
/** Ara adımdaki emrin listede görünen durumu */
const STAGE_TEXT: Partial<Record<TransferDto['stage'], string>> = translated({ picked: 'Toplandı', packed: 'Kolilendi', inspect: 'Kontrol bekliyor', putaway: 'Yerleştirme bekliyor', transit: 'Yolda' })
const STATUSES: readonly TransferStatus[] = ['draft', 'waiting', 'ready', 'done', 'cancelled']

/** Hızlı süzgecin alanları */
const FIELDS = translated([
  { value: 'number', label: 'Numara' },
  { value: 'sourceNo', label: 'Kaynak belge' },
  { value: 'documentNo', label: 'İrsaliye no' },
])
export function index(kind: Kind) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const k = KINDS[kind]
    const status = STATUSES.find((s) => s === ctx.query.status)
    const late = ctx.query.status === 'late'
    const today = localDate(new Date())
    const warehouses = await ctx.queries.ask(ListWarehouses, {})
    const warehouseId = warehouses.find((w) => w.id === ctx.query.warehouseId)?.id ?? ''
    // Cari adları yalnızca cariye göre aranınca okunur.
    const partners = ctx.query.qf === 'partnerId' && (await ctx.can('stock.move.read')) ? await ctx.queries.ask(ListGoodsOwners, {}) : []
    const fields = [...FIELDS, { value: 'partnerId', label: __('Cari'), options: partners.map((p) => ({ value: p.id, label: p.name })) }]
    const grid = pageRequest(ctx.query, fields)
    const [page, canCreate] = await Promise.all([
      ctx.queries.ask(PageTransfers, { types: k.types, ...(late ? { lateBefore: today } : status ? { status } : {}), ...(warehouseId ? { warehouseId } : {}), grid }),
      ctx.can('stock.transfer.create'),
    ])
    const [nameOf, partnerOf] = await Promise.all([ownerNames(ctx, page.rows), partnerNames(ctx, page.rows.map((t) => t.partnerId))])
    const current = late ? 'late' : (status ?? '')
    const href = (s: string, w: string) => {
      const q = new URLSearchParams({ ...(s ? { status: s } : {}), ...(w ? { warehouseId: w } : {}) }).toString()
      return `${ctx.url(`${kind}.index`)}${q ? `?${q}` : ''}`
    }
    const stageText = (t: (typeof page.rows)[number]) => (isOpen(t.status) ? STAGE_TEXT[t.stage] : undefined)
    return respond.view('stock::transfers/index', {
      k,
      status: current,
      receipts: kind === 'receipts' || kind === 'returns',
      partners: kind !== 'internal' && kind !== 'production',
      canCreate: canCreate && MANUAL_KINDS.includes(kind),
      ...pageGrid(grid, page, fields, (t) => ({
        ...t,
        typeLabel: TYPE_LABEL[t.type],
        ownerName: nameOf(t.ownerId),
        partnerName: partnerOf(t.partnerId),
        badge: stageText(t) ? { text: stageText(t)!, variant: 'primary' } : STATUS_BADGE[t.status],
        late: isOpen(t.status) ? Math.max(0, daysLate(t.scheduledDate, today)) : 0,
        scheduled: trDate(t.scheduledDate),
        done: trDate(t.doneDate),
      })),
      filters: [{ value: '', label: __('Tümü') }, ...STATUSES.map((s) => ({ value: s, label: STATUS_BADGE[s].text })), { value: 'late', label: __('Geciken') }].map((f) => ({
        ...f,
        href: href(f.value, warehouseId),
        active: f.value === current,
      })),
      warehouses: [{ id: '', name: __('Tüm depolar') }, ...warehouses].map((w) => ({ label: w.name, href: href(current, w.id), active: w.id === warehouseId })),
      links: { create: MANUAL_KINDS.includes(kind) ? ctx.url(`${kind}.new`) : '', show: (id: string) => ctx.url('transfers.show', { id }) },
    })
  }
}

interface Header {
  type: string
  warehouseId: string
  partnerId: string
  ownerId: string
  documentNo: string
  documentDate: string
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

const HEADER_KEYS = ['type', 'warehouseId', 'partnerId', 'ownerId', 'documentNo', 'documentDate', 'fromLocationId', 'toLocationId', 'scheduledDate', 'deliveryAddress', 'carrier', 'carrierTaxId', 'vehiclePlate', 'trailerPlate', 'driverName', 'driverNationalId', 'notes'] as const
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
  ...(h.partnerId ? { partnerId: h.partnerId } : {}),
  ...(h.documentNo ? { documentNo: h.documentNo } : {}),
  ...(h.documentDate ? { documentDate: h.documentDate } : {}),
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
  id: l.id,
  variantId: l.variantId,
  qty: l.qtyDemand,
  uomCode: l.uomCode,
  fromLocationId: l.fromLocationId,
  toLocationId: l.toLocationId,
  ...(l.sourceLineId ? { sourceLineId: l.sourceLineId } : {}),
  ...(l.unitCost ? { unitCost: l.unitCost } : {}),
})

/** Kaynak belgenin sayfası; belge başka modüldedir, izni olan açar. */
const SOURCE_PAGE: Readonly<Record<string, { path: string; permission: string }>> = {
  'stock.transfer': { path: '/stock/transfers', permission: 'stock.transfer.read' },
  'sales.order': { path: '/sales/orders', permission: 'sales.order.read' },
  'purchase.order': { path: '/purchase/orders', permission: 'purchase.order.read' },
  'logistics.order': { path: '/logistics/orders', permission: 'logistics.order.read' },
  'manufacturing.work-order': { path: '/manufacturing/work-orders', permission: 'manufacturing.work-order.read' },
  'maintenance.work-order': { path: '/maintenance/work-orders', permission: 'maintenance.work-order.read' },
  'project.project': { path: '/project/projects', permission: 'project.project.read' },
  'helpdesk.ticket': { path: '/helpdesk/tickets', permission: 'helpdesk.ticket.read' },
}

export interface PageExtra {
  failure?: FormFailure
  lineFailure?: FormFailure
  lineValues?: LineValues
  saved?: string
}

/** Emrin sıradaki depo işi: toplama, paketleme, sevk, rafa yerleştirme, başka depoya çıkış ya da oradan teslim alma */
type Work = '' | 'pick' | 'pack' | 'ship' | 'putaway' | 'dispatch' | 'arrival'
function workOf(doc: TransferDto): Work {
  if (doc.status !== 'ready' && doc.status !== 'waiting') return ''
  if (doc.stage === 'inspect' || doc.stage === 'putaway') return 'putaway'
  if (doc.stage === 'transit') return 'arrival'
  if (doc.type === 'internal' && doc.steps === 2) return 'dispatch'
  if (doc.type !== 'delivery' || doc.steps === 1) return ''
  if (doc.stage === '') return 'pick'
  return doc.steps === 3 && doc.stage === 'picked' ? 'pack' : 'ship'
}

/** Süreç çubuğu: adımlı sevkte toplama ve paketleme ayrı görünür. */
function progress(doc: TransferDto): Array<{ label: string; state: 'done' | 'current' | 'todo' }> {
  const work = workOf(doc)
  const stepped = doc.type === 'delivery' && doc.steps > 1
  const label = (labels: readonly string[], at: number) => labels.map((text, i) => ({ label: text, state: doc.status === 'cancelled' ? ('todo' as const) : i < at ? ('done' as const) : i === at ? ('current' as const) : ('todo' as const) }))
  if (doc.stage === 'transit') return label([__('Yola çıktı'), __('Yolda'), __('Teslim alındı')], doc.status === 'done' ? 2 : 1)
  if (doc.type === 'internal' && doc.steps === 2 && !doc.stage)
    return label([__('Taslak'), doc.status === 'waiting' ? __('Stok bekliyor') : __('Hazır'), __('Yolda'), __('Teslim alındı')], doc.status === 'draft' ? 0 : doc.status !== 'done' ? 1 : doc.followUps.some((f) => isOpen(f.status)) ? 2 : 3)
  const labels = stepped
    ? [__('Taslak'), doc.status === 'waiting' ? __('Stok bekliyor') : __('Toplama'), ...(doc.steps === 3 ? [__('Paketleme')] : []), __('Sevk'), __('Tamamlandı')]
    : [__('Taslak'), doc.status === 'waiting' ? __('Stok bekliyor') : doc.stage === 'inspect' ? __('Kontrol') : doc.stage === 'putaway' ? __('Yerleştirme') : __('Hazır'), __('Tamamlandı')]
  const at = doc.status === 'draft' ? 0 : doc.status === 'done' ? labels.length - 1 : work === 'pack' ? 2 : work === 'ship' ? labels.length - 2 : 1
  return label(labels, at)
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
  const canWriteOff = await ctx.can('stock.adjustment.approve')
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
  const given = !!doc && s !== 'draft' && s !== 'cancelled' && canUpdate
  const type = (doc?.type ?? header.type) as TransferType
  const incoming = type === 'receipt' || type === 'return_in' || type === 'production_in'
  const transportOnly = given && !incoming
  // Mal kabulde irsaliye bilgisi doğrulamayla birlikte yazılır, sonradan da tamamlanır.
  const hasDocument = type === 'receipt' || type === 'return_in'
  const documentOnly = given && hasDocument && !validating
  const actions: Array<{ text: string; icon: string; form: string }> = []
  if (doc) {
    if (s === 'draft' && canConfirm) actions.push({ text: __('Onayla'), icon: 'ti ti-check', form: 'act-confirm' })
    if (s === 'waiting' && canConfirm) actions.push({ text: __('Stoku denetle'), icon: 'ti ti-refresh', form: 'act-check' })
    if (work === 'ship' && canValidate) actions.push({ text: __('Sevk et'), icon: 'ti ti-truck-delivery', form: 'act-validate' })
    if ((work === 'pack' || work === 'ship') && canValidate) actions.push({ text: __('Toplamayı geri al'), icon: 'ti ti-arrow-back-up', form: 'act-undo-pick' })
    if (work === 'arrival' && canCancel) actions.push({ text: __('Gönderene geri yaz'), icon: 'ti ti-arrow-back-up', form: 'act-return-transit' })
    if (work === 'arrival' && canWriteOff) actions.push({ text: __('Kayıp olarak kapat'), icon: 'ti ti-alert-triangle', form: 'act-write-off' })
    if (work !== 'arrival' && (s === 'draft' || s === 'waiting' || s === 'ready') && canCancel) actions.push({ text: __('İptal et'), icon: 'ti ti-ban', form: 'act-cancel' })
    if (s === 'done' && canCreate && kind !== 'production' && !doc.stage && !doc.followUps.some((f) => f.stage === 'transit' && isOpen(f.status))) actions.push({ text: __('İade belgesi aç'), icon: 'ti ti-arrow-back-up', form: 'act-return' })
  }
  const [nameOf, owners] = await Promise.all([ownerNames(ctx, doc ? [doc] : []), editable && kind !== 'production' && (await ctx.can('stock.move.read')) ? ctx.queries.ask(ListGoodsOwners, {}) : []])
  // Pasif ya da görülemeyen cari, seçili kaldığı kayıtta listeden düşmez.
  const ownerOptions = [...owners.map((o) => ({ value: o.id, label: o.name })), ...(header.ownerId && !owners.some((o) => o.id === header.ownerId) ? [{ value: header.ownerId, label: nameOf(header.ownerId) }] : [])]
  const byId = new Map(locations.map((l) => [l.id, l]))
  // Yoldaki malın ara lokasyonu elle seçilmez.
  const stockOptions = locations.filter((l) => l.warehouseId && (!(l.isSystem && l.usage === 'transit') || l.id === header.fromLocationId)).map((l) => ({ value: l.id, label: l.path, sublabel: l.name }))
  const partnerOf = await partnerNames(ctx, [header.partnerId])
  const partnerOptions = [...owners.map((o) => ({ value: o.id, label: o.name })), ...(header.partnerId && !owners.some((o) => o.id === header.partnerId) ? [{ value: header.partnerId, label: partnerOf(header.partnerId) || __('Cari') }] : [])]
  const sees = !!doc && (await ctx.can('stock.move.read'))
  const [insights, requests, sameDocument] = await Promise.all([
    sees && isOpen(doc.status) ? ctx.queries.ask(GetTransferInsights, { id: doc.id }) : [],
    doc && isOpen(doc.status) ? ctx.queries.ask(ListTransfersBySource, { type: 'stock.transfer', id: doc.id }) : [],
    doc?.documentNo && doc.partnerId && s !== 'cancelled' ? ctx.queries.ask(ListTransfers, { partnerId: doc.partnerId, types: ['receipt'] }) : [],
  ])
  const insight = new Map(insights.map((i) => [i.lineId, i]))
  const show = (id: string) => ctx.url('transfers.show', { id })
  const todos = doc
    ? transferTodos({
        doc,
        today: localDate(new Date()),
        insights,
        // Karşı depodaki teslim alma emri de isteğin kaynağını taşır; istek onun asıl emriyle gösterilir.
        requests: requests.filter((r) => !r.originTransferId),
        duplicate: sameDocument.find((t) => t.id !== doc.id && t.id !== doc.backorderOfId && t.status !== 'cancelled' && t.documentNo === doc.documentNo) ?? null,
        can: { confirm: !!canConfirm, create: !!canCreate, update: !!canUpdate },
        show,
      })
    : []
  const sourceRoute = doc?.source ? SOURCE_PAGE[doc.source.type] : undefined
  const sourceHref = doc?.source && sourceRoute && (await ctx.can(sourceRoute.permission)) ? `${sourceRoute.path}/${doc.source.id}` : ''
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
      documentOnly,
      hasDocument,
      todos,
      requestFrom: todos.flatMap((t) => (t.action?.form?.startsWith('request-') ? [t.action.form.slice('request-'.length)] : [])),
      validating,
      work,
      stepped,
      packing: work === 'pack' && !!canValidate,
      packages: packages.map((p) => ({ ...p, content: p.lines.map((l) => `${l.variantCode}: ${amountText(l.qty, { min: 0, max: 3 })} ${l.uomCode}`).join(', ') })),
      canUnpack: !!canValidate && (s === 'ready' || s === 'waiting'),
      barcodeRequired: settings.barcodeRequired,
      submitText: work === 'pick' ? __('Topla') : work === 'putaway' ? (doc!.stage === 'inspect' ? __('Kontrolü tamamla') : __('Yerleştir')) : work === 'arrival' ? __('Teslim al') : work === 'dispatch' ? __('Yola çıkar') : __('Doğrula'),
      incoming,
      badge: doc ? (isOpen(doc.status) && STAGE_TEXT[doc.stage] ? { text: STAGE_TEXT[doc.stage]!, variant: 'primary' } : STATUS_BADGE[doc.status]) : null,
      // Yoldaki malda çıkış yeri, gönderen depodur.
      wayText: doc ? `${doc.stage === 'transit' && origin ? origin.fromLocationPath : doc.fromLocationPath} → ${doc.toLocationPath}` : '',
      actions,
      steps: doc ? progress(doc) : [],
      lines: (doc?.lines ?? []).map((l) => ({
        ...l,
        from: byId.get(l.fromLocationId)?.path ?? '',
        to: byId.get(l.toLocationId)?.path ?? '',
        remaining: Quantity.parse(l.qtyDemand, l.uomCode, 3).subtract(Quantity.parse(l.qtyDone, l.uomCode, 3)).toDecimalString(),
        toPack: Quantity.parse(l.qtyPicked, l.uomCode, 3).subtract(packed.get(l.id) ?? Quantity.parse('0', l.uomCode, 3)).toDecimalString(),
        shelfText: (insight.get(l.id)?.shelves ?? []).map((x) => `${x.path}${x.lotCode ? ` (${x.lotCode})` : ''}: ${amountText(x.qty, { min: 0, max: 3 })}`),
        lotText: l.lots.map((x) => `${x.code}: ${amountText(x.qty, { min: 0, max: 3 })}`).join(', '),
      })),
      options: {
        types: k.types.map((t) => ({ value: t, label: TYPE_LABEL[t] })),
        warehouses: warehouses.map((w) => ({ value: w.id, label: w.name, sublabel: w.code })),
        stock: stockOptions,
        owners: ownerOptions,
        partners: kind === 'internal' || kind === 'production' ? [] : partnerOptions,
        shelves: doc && (work === 'putaway' || work === 'arrival') ? stockOptions.filter((o) => o.value === doc.toLocationId || o.label.startsWith(`${doc.toLocationPath}/`)) : [],
        products: products.map((p) => ({ value: p.variantId, label: `${p.code} · ${p.name}`, sublabel: `${p.uomCode}${p.tracking === 'none' ? '' : p.tracking === 'lot' ? ' · lot takipli' : ' · seri takipli'}` })),
      },
      text: { scheduled: trDate(doc?.scheduledDate ?? null), done: trDate(doc?.doneDate ?? null) },
      ...extra,
      lv: extra.lineValues ?? { variantId: '', qty: '', unitCost: '' },
      links: {
        index: ctx.url(`${kind}.index`),
        action: doc ? ctx.url(transportOnly ? 'transfers.transport' : documentOnly ? 'transfers.document' : 'transfers.update', { id: doc.id }) : ctx.url(`${kind}.store`),
        lines: doc ? ctx.url('transfers.lines.store', { id: doc.id }) : '',
        removeLine: (lineId: string) => (doc ? ctx.url('transfers.lines.remove', { id: doc.id, lineId }) : ''),
        act: (a: string) => (doc ? ctx.url(`transfers.${a}`, { id: doc.id }) : ''),
        validate: doc ? ctx.url('transfers.validate', { id: doc.id }) : '',
        backorder: doc?.backorderOfId ? ctx.url('transfers.show', { id: doc.backorderOfId }) : '',
        returnOf: doc?.returnOfId ? ctx.url('transfers.show', { id: doc.returnOfId }) : '',
        scan: doc ? ctx.url('transfers.scan', { id: doc.id }) : '',
        packages: doc ? ctx.url('transfers.packages.store', { id: doc.id }) : '',
        unpack: (packageId: string) => (doc ? ctx.url('transfers.packages.remove', { id: doc.id, packageId }) : ''),
        source: sourceHref,
        request: doc ? ctx.url('transfers.request', { id: doc.id }) : '',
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
  partnerId: d.partnerId ?? '',
  documentNo: d.documentNo,
  documentDate: d.documentDate ?? '',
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
    }, { lineValues: { variantId: str(ctx.query.variantId), qty: '', unitCost: '' } })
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
  // Taslak satırın miktar ve maliyeti tabloda değişir (`line_qty_<satır>`, `line_cost_<satır>`).
  const typed = (key: string) => (typeof ctx.body[key] === 'string' ? str(ctx.body[key]).trim().replace(',', '.') : undefined)
  const lines = doc.lines.map((l) => {
    const { unitCost: before, ...line } = asLineInput(l)
    const unitCost = typed(`line_cost_${l.id}`) ?? before
    return { ...line, qty: typed(`line_qty_${l.id}`) ?? line.qty, ...(unitCost ? { unitCost } : {}) }
  })
  try {
    await ctx.commands.dispatch(UpdateTransfer, { id: doc.id, version: Number(ctx.body.version) || doc.version, ...headerInput(header), lines })
    return respond.redirect(`${ctx.url('transfers.show', { id: doc.id })}?saved=1`)
  } catch (error) {
    return page(ctx, kindOf(doc.type), { ...doc, lines: doc.lines.map((l, i) => ({ ...l, qtyDemand: lines[i]!.qty })) }, header, { failure: lineFailure(error, doc) }, 422)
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

/** Mal kabulün irsaliye numarası ve tarihi; kabulden sonra da yazılır. */
export async function document(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await ctx.queries.ask(GetTransfer, { id: ctx.params.id! })
  const { documentNo, documentDate } = readHeader(ctx)
  try {
    await ctx.commands.dispatch(SetTransferDocument, { id: doc.id, version: Number(ctx.body.version) || doc.version, documentNo, ...(documentDate ? { documentDate } : {}) })
    return respond.redirect(`${ctx.url('transfers.show', { id: doc.id })}?saved=1`)
  } catch (error) {
    return page(ctx, kindOf(doc.type), doc, { ...headerOf(doc), documentNo, documentDate }, { failure: formFailure(error) }, 422)
  }
}

/** Emrin eksik malını seçilen depodan ister: o depodan bu depoya taslak transfer açılır. */
export async function request(ctx: HttpRequestContext): Promise<HttpResponse> {
  const doc = await ctx.queries.ask(GetTransfer, { id: ctx.params.id! })
  const from = str(ctx.body.warehouseId)
  const variant = new Map(doc.lines.map((l) => [l.id, l.variantId]))
  const wanted = new Map<string, Quantity>()
  for (const i of await ctx.queries.ask(GetTransferInsights, { id: doc.id })) {
    const there = i.elsewhere.find((e) => e.warehouseId === from)
    const variantId = variant.get(i.lineId)
    if (!there || !variantId) continue
    const [available, missing] = [Quantity.parse(there.qty, 'x', 3), Quantity.parse(i.missing, 'x', 3)]
    const asked = (wanted.get(variantId) ?? Quantity.parse('0', 'x', 3)).add(missing)
    wanted.set(variantId, Number(available.toDecimalString()) < Number(asked.toDecimalString()) ? available : asked)
  }
  try {
    const t = await ctx.commands.dispatch(CreateTransfer, {
      type: 'internal',
      warehouseId: from,
      toLocationId: doc.fromLocationId,
      scheduledDate: localDate(new Date()),
      ...(doc.ownerId ? { ownerId: doc.ownerId } : {}),
      source: { type: 'stock.transfer', id: doc.id, no: doc.number },
      lines: [...wanted].map(([variantId, qty]) => ({ variantId, qty: qty.toDecimalString() })),
    })
    return respond.redirect(`${ctx.url('transfers.show', { id: t.id })}?saved=1`)
  } catch (error) {
    return page(ctx, kindOf(doc.type), doc, headerOf(doc), { failure: formFailure(error) }, 422)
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
  const { documentNo, documentDate } = readHeader(ctx)
  const given = { ...(documentNo ? { documentNo } : {}), ...(documentDate ? { documentDate } : {}) }
  try {
    const r = await ctx.commands.dispatch(ValidateTransfer, picked ? { id: doc.id } : { id: doc.id, lines: readLines(ctx, doc), ...given })
    return respond.redirect(`${ctx.url('transfers.show', { id: r.transfer.id })}?saved=1`)
  } catch (error) {
    return page(ctx, kindOf(doc.type), doc, { ...headerOf(doc), ...given }, { failure: lineFailure(error, doc) }, 422)
  }
}

export function act(command: 'confirm' | 'check' | 'cancel' | 'return' | 'return-transit' | 'write-off') {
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
              : command === 'return-transit'
                ? await ctx.commands.dispatch(ReturnFromTransit, { id: doc.id })
                : command === 'write-off'
                  ? await ctx.commands.dispatch(WriteOffTransit, { id: doc.id })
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
  const [nameOf, partnerOf] = await Promise.all([ownerNames(ctx, [doc]), partnerNames(ctx, [doc.partnerId])])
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
      ...fact(__('İrsaliye no'), [doc.documentNo, trDate(doc.documentDate)].filter(Boolean).join(' · ')),
      ...fact(__('Cari'), partnerOf(doc.partnerId)),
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
