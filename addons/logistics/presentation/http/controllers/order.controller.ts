/** Nakliye · Taşıma işleri: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, amountText, dateText, numberLocale, translated } from '@atlas/kernel'
import { localDate, pageGrid, pageRequest, processSteps, respond, stateTone, type CommandDefinition, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateOrder,
  DeleteOrder,
  GetOrder,
  PageOrders,
  UpdateOrder,
  ReleaseOrder,
  LoadOrder,
  DeliverOrder,
  InvoiceOrder,
  UninvoiceOrder,
  CancelOrder,
  OrderMachine,
  OrderLoadTypeOptions,
  OrderBodyOptions,
  OrderBoxOptions,
  ChargeStorage,
  OrderChargeKindOptions,
  SaveOrderCharges,
  type OrderCharge,
  OrderLegKindOptions,
  DeliveryResultOptions,
  ListOrderLegs,
  DeliverStop,
  MergeOrder,
  OrderStopKindOptions,
  OrderDepotOptions,
  OrderGoodsOwnerOptions,
  GetDepotChoices,
  ListOrderDepotRecords,
  ListTrips,
  ListOrderLinkChoices,
  GetOrderClaimLoss,
  GetOrderRate,
  ReceiveOrderPod,
  RateBasisOptions,
  OrderPanel,
  type OrderDto,
  type OrderInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'orders'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('logistics.order.create'), ctx.can('logistics.order.update'), ctx.can('logistics.order.delete')])
const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
const money = (v: string | null) =>
  v === null ? '' : Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 4 })
interface Option {
  readonly value: string
  readonly label: string
}
const optionLabel = (options: readonly Option[], value: string | null) =>
  options.find((o) => o.value === value)?.label ?? ''
/** Bağlı kaydı görme izni olmayan kullanıcıda liste boş kalır; ekran yine açılır. */
async function readable(load: () => Promise<Option[]>): Promise<Option[]> {
  try {
    return await load()
  } catch (error) {
    if (error instanceof AuthorizationError) return []
    throw error
  }
}

/** Kayıtlı bağlantı listede yoksa (pasif ya da izinsiz) kaybolmasın diye seçenek olarak eklenir. */
const withCurrent = (options: Option[], value: string | undefined): Option[] =>
  !value || options.some((o) => o.value === value) ? options : [...options, { value, label: __('Listede olmayan kayıt') }]

/** Kullanıcı listesini göremeyen kullanıcı kaydı yine de kendine alabilir. */
const withMe = (ctx: HttpRequestContext, options: Option[]): Option[] =>
  !ctx.userId || options.some((o) => o.value === ctx.userId) ? options : [{ value: ctx.userId, label: __('Ben') }, ...options]

const contactsPartnerOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListOrderLinkChoices, { source: 'contactsPartner' }))
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListOrderLinkChoices, { source: 'baseUser' }))
const tripOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListTrips, {})).map((d) => ({ value: d.id, label: d.number || d.id }))
  )
const financeInvoiceOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListOrderLinkChoices, { source: 'financeInvoice' }))
const statusLabel = (id: string) => OrderMachine.states.find((st) => st.id === id)?.label ?? id
/** "Araç ata" kendi sayfasında yapılır (order-plan.controller.ts). */
const TRANSITIONS: Readonly<Record<Exclude<(typeof OrderMachine.transitions)[number]['id'], 'plan'>, CommandDefinition<{ readonly id: string; readonly version: number }, OrderDto>>> = {
  'release': ReleaseOrder,
  'load': LoadOrder,
  'deliver': DeliverOrder,
  'invoice': InvoiceOrder,
  'uninvoice': UninvoiceOrder,
  'cancel': CancelOrder,
}
type TransitionId = keyof typeof TRANSITIONS
/** Düğmenin iletişim kutusunda sorduğu alanlar */
const ASKS: Readonly<Partial<Record<TransitionId, readonly string[]>>> = {
  'deliver': ['deliveredOn', 'deliveredTo', 'deliveryResult', 'deliveryNote'],
  'cancel': ['cancelReason'],
}
/** Kutunun açılıştaki değerleri kaydın bugünkü değerleridir. */
const askValues = (d: OrderDto): Record<string, string> => ({
  deliveredOn: d.deliveredOn ?? '',
  deliveredTo: d.deliveredTo,
  deliveryResult: 'ok',
  deliveryNote: '',
  cancelReason: d.cancelReason,
})

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: OrderDto) {
  const allowed = await Promise.all(OrderMachine.transitions.map((t) => ctx.can(`logistics.order.${t.id}`)))
  return {
    steps: processSteps(OrderMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(OrderMachine, record.status) },
    actions: OrderMachine.transitions
      .filter((_t, i) => allowed[i])
      .map((t) => {
        const blocked = (record.hasLegs && ['plan', 'release', 'load', 'deliver'].includes(t.id)) || (!!record.parentId && ['invoice', 'uninvoice', 'cancel'].includes(t.id))
        const ready = !blocked && (t.from as readonly string[]).includes(record.status)
        return {
          id: t.id,
          text: t.label,
          group: t.group,
          ask: t.id in ASKS,
          href: t.id === 'plan' && ready ? ctx.url(`${PREFIX}.assign`, { id: record.id }) : '',
          disabled: !ready,
          title: ready ? t.label : blocked ? (record.hasLegs ? __('Ayağın kendi kaydından yapılır') : __('Ana işten yapılır')) : __('Bu durumda yapılamaz (şu an: {status})', { status: statusLabel(record.status) }),
        }
      }),
  }
}

/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canReport, canExport] = await Promise.all([ctx.can('logistics.order.report'), ctx.can('logistics.order.export')])
  const canInvoice = await ctx.can('logistics.order.invoice')
  return [
    ...(canInvoice ? [{ text: __('Faturalanacak işler'), icon: 'ti ti-file-invoice', href: ctx.url(`${PREFIX}.invoicing`) }] : []),
    ...(canReport ? [{ text: __('Müşteri kârlılığı'), icon: 'ti ti-chart-bar', href: ctx.url(`${PREFIX}.report-customers`) }] : []),
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}

/** Listenin öbür görünümleri */
export function orderViews(ctx: HttpRequestContext, current: 'index' | 'board' | 'calendar') {
  const mine = false
  const href = (name: string, own: boolean) => `${ctx.url(`${PREFIX}.${name}`)}${own ? '?mine=1' : ''}`
  const views = [
    { name: 'index', text: __('Liste'), icon: 'ti ti-list' },
    { name: 'board', text: __('Taşıma işleri panosu'), icon: 'ti ti-layout-kanban' },
    { name: 'calendar', text: __('Yükleme takvimi'), icon: 'ti ti-calendar' },
  ]
  return [
    ...views.filter((v) => v.name !== current).map((v) => ({ text: v.text, icon: v.icon, href: href(v.name, mine) })),
  ]
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, contactsPartnerChoices, tripChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    contactsPartnerOptions(ctx),
    tripOptions(ctx),
  ])
  const fields = [
    { value: 'number', label: __('İş no') },
    { value: 'customerId', label: __('Müşteri'), options: contactsPartnerChoices },
    { value: 'loadPlace', label: __('Yükleme yeri') },
    { value: 'unloadPlace', label: __('Teslim yeri') },
    { value: 'cargo', label: __('Yük') },
    { value: 'tripId', label: __('Sefer'), options: tripChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageOrders, { grid })
  return respond.view('logistics::orders/index', {
    canCreate,
    views: orderViews(ctx, 'index'),
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.number, optionLabel(contactsPartnerChoices, d.customerId), dmy(d.loadOn), d.loadPlace, d.unloadPlace, d.cargo, d.hasLegs ? __('Ayaklı') : optionLabel(tripChoices, d.tripId), money(d.saleAmount), money(d.cost), money(d.profit), statusLabel(d.status)],
      tone: stateTone(OrderMachine, d.status),
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface StopValues {
  kind: string
  place: string
  address: string
  contact: string
}
/** Formdaki en büyük durak sırası; silinen satırın yeri boş kalır. */
const MAX_STOP_INDEX = 500
/** Alan adları l<sıra>_<alan> biçimindedir. El değmemiş satır kaydedilmez. */
const readStops = (ctx: HttpRequestContext): StopValues[] =>
  Array.from({ length: Math.min(Number(str(ctx.body.lineCount)) || 0, MAX_STOP_INDEX) }, (_v, i) => {
    const at = (name: string) => str(ctx.body[`l${i}_${name}`])
    return { kind: at('kind'), place: at('place'), address: at('address'), contact: at('contact') }
  }).filter((s) => s.place || s.address || s.contact)

/** Depo kaydının durumu (stok transferi) */
const DEPOT_STATUS: Readonly<Record<string, { readonly text: string; readonly variant: string }>> = translated({
  draft: { text: 'Taslak', variant: 'neutral' },
  waiting: { text: 'Depoda mal yetersiz', variant: 'warning' },
  ready: { text: 'Depoda bekleniyor', variant: 'primary' },
  done: { text: 'Depoda tamamlandı', variant: 'success' },
  cancelled: { text: 'İptal', variant: 'danger' },
})
const qtyText = (v: string) => amountText(v, { min: 0, max: 3 })

async function depotRecords(ctx: HttpRequestContext, orderId: string) {
  const [rows, canOpen] = await Promise.all([ctx.queries.ask(ListOrderDepotRecords, { orderId }), ctx.can('stock.transfer.read')])
  return rows.map((x) => ({
    number: x.number,
    href: canOpen ? `/stock/transfers/${x.id}` : '',
    type: x.type === 'in' ? __('Giriş') : __('Çıkış'),
    badge: DEPOT_STATUS[x.status] ?? { text: x.status, variant: 'neutral' },
    day: dmy(x.doneDate ?? x.date),
    goods: x.lines.map((l) => (x.status === 'done' ? `${l.name}: ${qtyText(l.qtyDone)} / ${qtyText(l.qty)} ${l.uomCode}` : `${l.name}: ${qtyText(l.qty)} ${l.uomCode}`)),
  }))
}

interface GoodsValues {
  variantId: string
  qty: string
}
/** Mal satırlarının alan adları g<sıra>_<alan> biçimindedir. */
export const readGoods = (ctx: HttpRequestContext): GoodsValues[] =>
  Array.from({ length: Math.min(Number(str(ctx.body.goodsCount)) || 0, MAX_STOP_INDEX) }, (_v, i) => ({ variantId: str(ctx.body[`g${i}_variantId`]), qty: str(ctx.body[`g${i}_qty`]) })).filter((g) => g.variantId || g.qty)

interface Values {
  depot: string
  warehouseId: string
  goodsOwner: string
  goods: GoodsValues[]
  customerId: string
  customerRef: string
  saleAmount: string
  ownerId: string
  loadPlace: string
  loadAddress: string
  loadOn: string
  loadTime: string
  loadContact: string
  stops: StopValues[]
  unloadPlace: string
  unloadAddress: string
  unloadOn: string
  unloadTime: string
  receiver: string
  receiverPhone: string
  loadType: string
  cargo: string
  weightKg: string
  pallets: string
  body: string
  box: string
  unNo: string
  notes: string
}

const resultBadge = (result: string | null | undefined) => (result ? { text: optionLabel(DeliveryResultOptions, result), variant: result === 'ok' ? 'success' : 'danger' } : null)

interface ChargeValues {
  kind: string
  description: string
  amount: string
}
/** Ücret satırlarının alan adları c<sıra>_<alan> biçimindedir. El değmemiş satır kaydedilmez. */
const readCharges = (ctx: HttpRequestContext): ChargeValues[] =>
  Array.from({ length: Math.min(Number(str(ctx.body.chargeCount)) || 0, MAX_STOP_INDEX) }, (_v, i) => ({ kind: str(ctx.body[`c${i}_kind`]), description: str(ctx.body[`c${i}_description`]), amount: str(ctx.body[`c${i}_amount`]).trim() })).filter((c) => c.description || c.amount)

/** Ek ücretler; ayakta gösterilmez, faturası açılan işte yalnızca okunur */
async function chargeScreen(ctx: HttpRequestContext, d: OrderDto | undefined, given: ChargeValues[] | undefined) {
  if (!d || d.parentId) return { show: false }
  const [canUpdate, canInvoice] = await Promise.all([ctx.can('logistics.order.update'), ctx.can('logistics.order.invoice')])
  const editable = canUpdate && !d.invoiceId && d.status !== 'invoiced'
  return {
    show: editable || d.charges.length > 0,
    editable,
    failed: !!given,
    kinds: OrderChargeKindOptions,
    rows: given ?? d.charges,
    total: money(d.chargesTotal),
    facts: d.charges.map((c) => ({ label: [optionLabel(OrderChargeKindOptions, c.kind), c.description].filter(Boolean).join(': '), value: money(c.amount) })),
    canStore: d.hasLegs,
    canInvoice: canInvoice && d.status === 'cancelled' && d.charges.length > 0,
    invoiceUrl: ctx.url('orders.invoicing-save'),
  }
}

/** Ana işin ayakları ve ayağın ana işi */
async function legRows(ctx: HttpRequestContext, d: OrderDto, trips: readonly Option[]) {
  const legs = d.hasLegs ? await ctx.queries.ask(ListOrderLegs, { id: d.id }) : []
  return legs.map((l) => ({
    number: l.number,
    href: ctx.url(`${PREFIX}.show`, { id: l.id }),
    kind: optionLabel(OrderLegKindOptions, l.legKind),
    places: [l.loadPlace, ...l.stops.map((s) => s.place), l.unloadPlace].join(' - '),
    day: dmy(l.loadOn),
    trip: optionLabel([...trips], l.tripId),
    cost: money(l.cost),
    badge: { text: statusLabel(l.status), variant: stateTone(OrderMachine, l.status) },
    assign: l.status === 'requested' ? ctx.url(`${PREFIX}.assign`, { id: l.id }) : '',
  }))
}

/** Duraklar ve son teslim: sonucu, yoldaki işte bildirme formu */
function deliveries(d: OrderDto) {
  if (d.hasLegs || !['in_transit', 'delivered', 'invoiced'].includes(d.status)) return []
  const rows = d.stops.map((s, index) => ({ index, kind: optionLabel(OrderStopKindOptions, s.kind), place: s.place, day: dmy(s.doneOn ?? null), to: s.deliveredTo ?? '', note: s.note ?? '', badge: resultBadge(s.result), open: d.status === 'in_transit' && !s.result }))
  return [...rows, { index: -1, kind: __('Son teslim'), place: d.unloadPlace, day: dmy(d.deliveredOn), to: d.deliveredTo, note: d.deliveryNote, badge: resultBadge(d.deliveryResult), open: false }]
}

/** İşin seferi ve faturası, izne göre */
async function related(ctx: HttpRequestContext, d: OrderDto) {
  const [trip, invoice] = await Promise.all([d.tripId && ctx.can('logistics.trip.read'), d.invoiceId && ctx.can('finance.invoice.read')])
  const canPlan = !d.hasLegs && d.status !== 'invoiced' && d.status !== 'cancelled' && (await ctx.can('logistics.order.plan'))
  return [
    ...(d.parentId ? [{ text: __('Ana işi aç'), icon: 'ti ti-arrow-up', href: ctx.url(`${PREFIX}.show`, { id: d.parentId }) }] : []),
    ...(canPlan ? [{ text: __('Ayaklara böl'), icon: 'ti ti-arrows-exchange', href: ctx.url(`${PREFIX}.split`, { id: d.id }) }] : []),
    ...(trip ? [{ text: __('Seferi aç'), icon: 'ti ti-truck-delivery', href: ctx.url('trips.show', { id: d.tripId! }) }] : []),
    ...(d.hasLegs || d.status === 'requested' || d.status === 'cancelled' ? [] : [{ text: __('Teslim tutanağı'), icon: 'ti ti-printer', href: ctx.url(`${PREFIX}.delivery-note`, { id: d.id }), attributes: { 'data-turbo': 'false', download: '' } }]),
    ...(['in_transit', 'delivered', 'invoiced'].includes(d.status) && !d.hasLegs && (await ctx.can('logistics.claim.create')) ? [{ text: __('Hasar kaydı aç'), icon: 'ti ti-alert-triangle', href: `${ctx.url('claims.new')}?order=${d.id}` }] : []),
    ...(invoice ? [{ text: __('Faturayı aç'), icon: 'ti ti-file-invoice', href: `/finance/invoices/${d.invoiceId}` }] : []),
  ]
}

/** Satış alanının altında müşterinin hat fiyatı */
async function rateHint(ctx: HttpRequestContext, d?: OrderDto): Promise<string> {
  if (!d) return __('Boş bırakırsanız müşterinin hat fiyatı yazılır')
  const rate = d.parentId ? null : await ctx.queries.ask(GetOrderRate, { id: d.id })
  if (!rate) return ''
  const basis = optionLabel(RateBasisOptions, rate.basis)
  return rate.amount === null ? __('Hat fiyatı: {basis} {price} TL; tutar için ağırlığı ya da paleti yazın', { basis, price: money(rate.price) }) : rate.basis === 'trip' ? __('Hat fiyatı: {amount} TL', { amount: money(rate.amount) }) : __('Hat fiyatı: {amount} TL ({basis} {price} TL)', { amount: money(rate.amount), basis, price: money(rate.price) })
}

/** Müşteriye verilen takip adresi; ayakta ve değiştirme izni olmayanda gösterilmez */
async function trackingScreen(ctx: HttpRequestContext, d: OrderDto | undefined) {
  if (!d || d.parentId || d.status === 'cancelled' || !(await ctx.can('logistics.order.update'))) return null
  const url = d.trackingToken ? ctx.fullUrl('tracking.show', { token: d.trackingToken }) : ''
  return { url, share: url ? `https://wa.me/?text=${encodeURIComponent(__('{number} numaralı yükünüzü buradan takip edebilirsiniz: {url}', { number: d.number, url }))}` : '' }
}

async function form(
  ctx: HttpRequestContext,
  record: OrderDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string; stopValues?: Record<string, string>; chargeValues?: ChargeValues[]; podValue?: string; asking?: { id: TransitionId; values: Record<string, string> } },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [contactsPartnerChoices, baseUserChoices, tripChoices, financeInvoiceChoices] = await Promise.all([contactsPartnerOptions(ctx), baseUserOptions(ctx), tripOptions(ctx), financeInvoiceOptions(ctx)])
  const [depotChoices, depotRows] = await Promise.all([ctx.queries.ask(GetDepotChoices, {}), record ? depotRecords(ctx, record.id) : []])
  const open = !record || (OrderMachine.editable as readonly string[]).includes(record.status)
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  const claimLoss = record && (await ctx.can('logistics.claim.read')) ? await ctx.queries.ask(GetOrderClaimLoss, { id: record.id }) : null
  const panels = record ? await ctx.panels(OrderPanel, { orderId: record.id, status: record.status }) : []
  return respond.view(
    'logistics::orders/form',
    {
      record: record ?? null,
      title: record ? record.cargo : __('Yeni taşıma işi'),
      number: record ? record.number : '',
      values: { stops: [], goods: [], ...values },
      depotRows,
      options: {
        customerId: withCurrent(contactsPartnerChoices, values.customerId),
        ownerId: withCurrent(withMe(ctx, baseUserChoices), values.ownerId),
        loadType: OrderLoadTypeOptions,
        body: OrderBodyOptions,
        box: OrderBoxOptions,
        result: DeliveryResultOptions,
        stopKind: OrderStopKindOptions,
        depot: OrderDepotOptions,
        goodsOwner: OrderGoodsOwnerOptions,
        /** Stok kurulu değilse ya da kullanıcı stoğu göremiyorsa bölüm açılmaz. */
        depotForm: depotChoices !== null,
        warehouseId: withCurrent([...(depotChoices?.warehouses ?? [])], values.warehouseId),
        product: (values.goods ?? []).reduce((all, g) => withCurrent(all, g.variantId), [...(depotChoices?.products ?? [])]),
      },
      editable: record ? canUpdate && open : canCreate,
      system: record ? { tripId: optionLabel(tripChoices, record.tripId), cost: money(record.cost), profit: money(record.profit), deliveredOn: dmy(record.deliveredOn), deliveredTo: record.deliveredTo, invoiceId: optionLabel(financeInvoiceChoices, record.invoiceId), cancelReason: record.cancelReason } : {},
      asking: null,
      askValues: record ? askValues(record) : {},
      deletable: !!record && canDelete && record.status === OrderMachine.initial,
      ...flow,
      legs: record ? await legRows(ctx, record, tripChoices) : [],
      canMerge: !!record?.hasLegs && record.status === 'requested' && (await ctx.can('logistics.order.plan')),
      deliveries: record ? deliveries(record) : [],
      canDeliver: !!record && (await ctx.can('logistics.order.deliver')),
      stopValues: {},
      charges: await chargeScreen(ctx, record, extra.chargeValues),
      rateHint: await rateHint(ctx, record),
      pod: {
        show: !!record && !record.parentId && (record.status === 'delivered' || record.status === 'invoiced'),
        editable: await ctx.can('logistics.order.deliver'),
        date: dmy(record?.podOn ?? null),
        value: extra.podValue ?? record?.podOn ?? localDate(new Date()),
      },
      tracking: await trackingScreen(ctx, record),
      related: record ? await related(ctx, record) : [],
      figs: record
        ? [
            { label: __('Satış (TL)'), value: money(record.saleAmount) || '–' },
            ...(record.charges.length ? [{ label: __('Ek ücretler (TL)'), value: money(record.chargesTotal) }] : []),
            ...(claimLoss === null ? [] : [{ label: __('Hasar zararı (TL)'), value: money(claimLoss) }]),
            ...(record.cost === null ? [] : [{ label: __('Maliyet payı (TL)'), value: money(record.cost) }, { label: __('Kâr (TL)'), value: money(record.profit) }]),
          ]
        : [],
      panels,
      ...extra,
      links: {
        index: ctx.url(`${PREFIX}.index`),
        action: record ? ctx.url(`${PREFIX}.update`, { id: record.id }) : ctx.url(`${PREFIX}.store`),
        remove: record ? ctx.url(`${PREFIX}.delete`, { id: record.id }) : '',
        copy: record && canCreate ? `${ctx.url(`${PREFIX}.new`)}?from=${record.id}` : '',
        act: (t: string) => (record ? ctx.url(`${PREFIX}.${t}`, { id: record.id }) : ''),
      },
    },
    status
  )
}

const depotOf = (d?: OrderDto): Pick<Values, 'depot' | 'warehouseId' | 'goodsOwner' | 'goods'> => ({
  depot: d?.depot ?? '',
  warehouseId: d?.warehouseId ?? '',
  goodsOwner: d?.goodsOwner ?? 'customer',
  goods: (d?.goods ?? []).map((g) => ({ ...g })),
})

const valuesOf = (d: OrderDto): Values => ({
  ...depotOf(d),
  customerId: d.customerId ?? '',
  customerRef: d.customerRef,
  saleAmount: d.saleAmount ?? '',
  ownerId: d.ownerId ?? '',
  loadPlace: d.loadPlace,
  loadAddress: d.loadAddress,
  loadOn: d.loadOn ?? '',
  loadTime: d.loadTime,
  loadContact: d.loadContact,
  stops: d.stops.map((s) => ({ ...s })),
  unloadPlace: d.unloadPlace,
  unloadAddress: d.unloadAddress,
  unloadOn: d.unloadOn ?? '',
  unloadTime: d.unloadTime,
  receiver: d.receiver,
  receiverPhone: d.receiverPhone,
  loadType: d.loadType ?? '',
  cargo: d.cargo,
  weightKg: d.weightKg ?? '',
  pallets: d.pallets === null ? '' : String(d.pallets),
  body: d.body ?? '',
  box: d.box ?? '',
  unNo: d.unNo,
  notes: d.notes,
})

/** Bölüm formda yoksa (stok kurulu değil ya da izin yok) kayıttaki depo bilgisi korunur. */
const read = (ctx: HttpRequestContext, record?: OrderDto): Values => ({
  ...(ctx.body.depotForm ? { depot: str(ctx.body.depot), warehouseId: str(ctx.body.warehouseId), goodsOwner: str(ctx.body.goodsOwner), goods: readGoods(ctx) } : depotOf(record)),
  customerId: str(ctx.body.customerId),
  customerRef: str(ctx.body.customerRef),
  saleAmount: str(ctx.body.saleAmount),
  ownerId: str(ctx.body.ownerId),
  loadPlace: str(ctx.body.loadPlace),
  loadAddress: str(ctx.body.loadAddress),
  loadOn: str(ctx.body.loadOn),
  loadTime: str(ctx.body.loadTime),
  loadContact: str(ctx.body.loadContact),
  stops: readStops(ctx),
  unloadPlace: str(ctx.body.unloadPlace),
  unloadAddress: str(ctx.body.unloadAddress),
  unloadOn: str(ctx.body.unloadOn),
  unloadTime: str(ctx.body.unloadTime),
  receiver: str(ctx.body.receiver),
  receiverPhone: str(ctx.body.receiverPhone),
  loadType: str(ctx.body.loadType),
  cargo: str(ctx.body.cargo),
  weightKg: str(ctx.body.weightKg),
  pallets: str(ctx.body.pallets),
  body: str(ctx.body.body),
  box: str(ctx.body.box),
  unNo: str(ctx.body.unNo),
  notes: str(ctx.body.notes),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.customerId ? { customerId: v.customerId } : {}),
    customerRef: v.customerRef,
    ...(v.saleAmount ? { saleAmount: v.saleAmount } : {}),
    ...(v.ownerId ? { ownerId: v.ownerId } : {}),
    loadPlace: v.loadPlace,
    loadAddress: v.loadAddress,
    ...(v.loadOn ? { loadOn: v.loadOn } : {}),
    loadTime: v.loadTime,
    loadContact: v.loadContact,
    stops: v.stops,
    unloadPlace: v.unloadPlace,
    unloadAddress: v.unloadAddress,
    ...(v.unloadOn ? { unloadOn: v.unloadOn } : {}),
    unloadTime: v.unloadTime,
    receiver: v.receiver,
    receiverPhone: v.receiverPhone,
    ...(v.loadType ? { loadType: v.loadType } : {}),
    cargo: v.cargo,
    ...(v.weightKg ? { weightKg: v.weightKg } : {}),
    ...(v.pallets ? { pallets: Number(v.pallets) } : {}),
    ...(v.body ? { body: v.body } : {}),
    ...(v.box ? { box: v.box } : {}),
    unNo: v.unNo,
    ...(v.depot ? { depot: v.depot, warehouseId: v.warehouseId, goodsOwner: v.goodsOwner, goods: v.goods } : {}),
    notes: v.notes,
  }) as OrderInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (ctx: HttpRequestContext): Partial<Values> => ({
  ownerId: ctx.userId ?? '',
  loadOn: localDate(new Date()),
  loadType: 'full',
})

/** Yeni kayıt formu; `?from=<kayıt>` ile var olan kaydın değerleri dolu gelir. */
export async function create(ctx: HttpRequestContext): Promise<HttpResponse> {
  const from = ctx.query.from
  if (typeof from !== 'string' || !from) return form(ctx, undefined, defaults(ctx), {})
  const source = valuesOf(await ctx.queries.ask(GetOrder, { id: from }))
  return form(ctx, undefined, source, {})
}

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateOrder, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetOrder, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetOrder, { id: ctx.params.id! })
  const v = read(ctx, record)
  try {
    await ctx.commands.dispatch(UpdateOrder, {
      ...inputOf(v),
      id: record.id,
      version: Number(ctx.body.version) || record.version,
    })
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, record, v, { failure: formFailure(error) }, 422)
  }
}

export async function confirmDelete(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetOrder, { id: ctx.params.id! })
  return respond.view('logistics::orders/delete', {
    record,
    title: record.cargo,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

/** Kayıt sayfası, yapılamayan işlemin hatasıyla */
export const failed = (ctx: HttpRequestContext, record: OrderDto, failure: FormFailure) => form(ctx, record, valuesOf(record), { failure }, 422)

/** Süreç düğmesi: durum geçişi komutunu çalıştırır; hata kayıt sayfasında gösterilir. */
export function act(transition: TransitionId) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const record = await ctx.queries.ask(GetOrder, { id: ctx.params.id! })
    const asked = ASKS[transition] && Object.fromEntries(ASKS[transition].map((name) => [name, str(ctx.body[name])]))
    try {
      await ctx.commands.dispatch(TRANSITIONS[transition], {
        id: record.id,
        version: Number(ctx.body.version) || record.version,
        ...asked,
      })
      return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
    } catch (error) {
      return form(ctx, record, valuesOf(record), { failure: formFailure(error), ...(asked ? { asking: { id: transition, values: asked } } : {}) }, 422)
    }
  }
}

/** Yoldaki işin durağını sonucuyla kapatır. */
export async function deliverStop(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetOrder, { id: ctx.params.id! })
  const given = { index: str(ctx.body.index), result: str(ctx.body.result), deliveredTo: str(ctx.body.deliveredTo), note: str(ctx.body.note) }
  try {
    await ctx.commands.dispatch(DeliverStop, { id: record.id, version: Number(ctx.body.version) || record.version, ...given, index: Number(given.index) } as never)
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, record, valuesOf(record), { failure: formFailure(error), stopValues: given }, 422)
  }
}

/** Müşteriye yansıtılan ek ücretleri kaydeder. */
export async function saveCharges(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetOrder, { id: ctx.params.id! })
  const chargeValues = readCharges(ctx)
  try {
    await ctx.commands.dispatch(SaveOrderCharges, { id: record.id, version: Number(ctx.body.version) || record.version, charges: chargeValues as OrderCharge[] })
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, record, valuesOf(record), { failure: formFailure(error), chargeValues }, 422)
  }
}

/** Depoda bekleme ücretini hesaplayıp ek ücretlere yazar. */
export async function chargeStorage(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetOrder, { id: ctx.params.id! })
  try {
    await ctx.commands.dispatch(ChargeStorage, { id: record.id, version: Number(ctx.body.version) || record.version })
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}

/** İmzalı irsaliyenin döndüğü günü yazar; gün boşsa kaydı geri alır. */
export async function receivePod(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetOrder, { id: ctx.params.id! })
  const podValue = str(ctx.body.receivedOn)
  try {
    await ctx.commands.dispatch(ReceiveOrderPod, { id: record.id, version: Number(ctx.body.version) || record.version, ...(podValue ? { receivedOn: podValue } : {}) })
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, record, valuesOf(record), { failure: formFailure(error), podValue }, 422)
  }
}

/** Ayakları kaldırıp işi yeniden tek parça yapar. */
export async function merge(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetOrder, { id: ctx.params.id! })
  try {
    await ctx.commands.dispatch(MergeOrder, { id: record.id, version: Number(ctx.body.version) || record.version })
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteOrder, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetOrder, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
