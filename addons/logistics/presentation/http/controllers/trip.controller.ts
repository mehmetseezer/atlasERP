/** Nakliye · Seferler: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, amountText, dateText, dateTimeText, numberLocale, translated } from '@atlas/kernel'
import { localDate, sumDecimals, pageGrid, pageRequest, processSteps, respond, stateTone, type CommandDefinition, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateTrip,
  DeleteTrip,
  GetTrip,
  PageTrips,
  UpdateTrip,
  DepartTrip,
  CompleteTrip,
  CancelTrip,
  CreateTripBill,
  GetTripChecks,
  GetTripRoute,
  LinkTripBill,
  GetTripAdvances,
  GiveTripAdvance,
  ListAdvanceAccounts,
  WithdrawTripAdvance,
  ListTripBillChoices,
  UnlinkTripBill,
  RenewTripLink,
  TripMachine,
  TripSourceOptions,
  ListCarriers,
  ListOrders,
  ListCarrierVehicles,
  ListCarrierDrivers,
  ListTripLinkChoices,
  TripPanel,
  type TripDetailDto,
  type TripDocumentInput,
} from '../../../contracts/index.ts'
import { lineInputs, lineScreen, lineValues, readLines, type LineValues } from './trip-line.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import { positionUrl, routeScreen } from '../route-screen.ts'

const PREFIX = 'trips'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('logistics.trip.create'), ctx.can('logistics.trip.update'), ctx.can('logistics.trip.delete')])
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

const fleetVehicleOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListTripLinkChoices, { source: 'fleetVehicle' }))
const fleetDriverOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListTripLinkChoices, { source: 'fleetDriver' }))
const carrierOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListCarriers, {})).map((d) => ({ value: d.id, label: d.name || d.id }))
  )
const carrierVehicleOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListCarrierVehicles, {})).map((d) => ({ value: d.id, label: d.plate || d.id }))
  )
const carrierDriverOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListCarrierDrivers, {})).map((d) => ({ value: d.id, label: d.name || d.id }))
  )
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListTripLinkChoices, { source: 'baseUser' }))
const financeVendorBillOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListTripLinkChoices, { source: 'financeVendorBill' }))
const statusLabel = (id: string) => TripMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS: Readonly<Record<(typeof TripMachine.transitions)[number]['id'], CommandDefinition<{ readonly id: string; readonly version: number }, TripDetailDto>>> = {
  'depart': DepartTrip,
  'complete': CompleteTrip,
  'cancel': CancelTrip,
}
type TransitionId = keyof typeof TRANSITIONS
/** Düğmenin iletişim kutusunda sorduğu alanlar */
const ASKS: Readonly<Partial<Record<TransitionId, readonly string[]>>> = {
  'cancel': ['cancelReason'],
}
/** Kutunun açılıştaki değerleri kaydın bugünkü değerleridir. */
const askValues = (d: TripDetailDto): Record<string, string> => ({
  cancelReason: d.cancelReason,
})

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: TripDetailDto) {
  const allowed = await Promise.all(TripMachine.transitions.map((t) => ctx.can(`logistics.trip.${t.id}`)))
  return {
    steps: processSteps(TripMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(TripMachine, record.status) },
    actions: TripMachine.transitions
      .filter((_t, i) => allowed[i])
      .map((t) => {
        const ready = (t.from as readonly string[]).includes(record.status)
        return {
          id: t.id,
          text: t.label,
          group: t.group,
          ask: t.id in ASKS,
          disabled: !ready,
          title: ready ? t.label : __('Bu durumda yapılamaz (şu an: {status})', { status: statusLabel(record.status) }),
        }
      }),
  }
}

/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canReport, canExport] = await Promise.all([ctx.can('logistics.trip.report'), ctx.can('logistics.trip.export')])
  return [
    ...(canReport ? [{ text: __('Sefer kârlılığı'), icon: 'ti ti-chart-bar', href: ctx.url(`${PREFIX}.report-profit`) }] : []),
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}

/** Listenin öbür görünümleri */
export function tripViews(ctx: HttpRequestContext, current: 'index' | 'board' | 'calendar') {
  const mine = false
  const href = (name: string, own: boolean) => `${ctx.url(`${PREFIX}.${name}`)}${own ? '?mine=1' : ''}`
  const views = [
    { name: 'index', text: __('Liste'), icon: 'ti ti-list' },
    { name: 'calendar', text: __('Sefer takvimi'), icon: 'ti ti-calendar' },
  ]
  return [
    ...views.filter((v) => v.name !== current).map((v) => ({ text: v.text, icon: v.icon, href: href(v.name, mine) })),
  ]
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, fleetDriverChoices, carrierChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    fleetDriverOptions(ctx),
    carrierOptions(ctx),
  ])
  const fields = [
    { value: 'number', label: __('Sefer no') },
    { value: 'plate', label: __('Plaka') },
    { value: 'carrierId', label: __('Nakliyeci'), options: carrierChoices },
    { value: 'driverId', label: __('Sürücümüz'), options: fleetDriverChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageTrips, { grid })
  return respond.view('logistics::trips/index', {
    canCreate,
    views: tripViews(ctx, 'index'),
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.number, dmy(d.departsOn), optionLabel(TripSourceOptions, d.source), d.plate, optionLabel(carrierChoices, d.carrierId), optionLabel(fleetDriverChoices, d.driverId), money(d.revenue), money(d.cost), money(d.profit), money(d.amountTotal), statusLabel(d.status)],
      tone: stateTone(TripMachine, d.status),
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  source: string
  vehicleId: string
  driverId: string
  carrierId: string
  purchaseAmount: string
  carrierVehicleId: string
  carrierDriverId: string
  departsOn: string
  returnsOn: string
  managerId: string
  notes: string
  lines: LineValues[]
}

interface BillValues {
  billId: string
  amount: string
}
const CHECKS = translated({ ok: ['Tamam', 'success'], soon: ['Yaklaşıyor', 'warning'], warn: ['Dikkat', 'warning'], missing: ['Eksik', 'warning'], expired: ['Süresi doldu', 'danger'], unknown: ['Görülemiyor', 'neutral'] } as const)

/** Nakliyeci faturasının durumu; faturası olmayan seferde bağlanabilecek gelen faturalar */
async function billOf(ctx: HttpRequestContext, d: TripDetailDto, linking: BillValues | undefined) {
  if (d.source !== 'carrier' || d.status === 'cancelled') return null
  const canBill = await ctx.can('logistics.trip.bill')
  const choices = !d.billId && canBill ? await ctx.queries.ask(ListTripBillChoices, { id: d.id }) : []
  const agreed = sumDecimals([d.purchaseAmount, d.carrierExtra])
  const differs = d.billedAmount !== null && d.purchaseAmount !== null && Number(d.billedAmount) !== Number(agreed)
  return {
    facts: [
      { label: __('Anlaşılan (TL)'), value: money(d.purchaseAmount) || __('Girilmedi') },
      ...(Number(d.carrierExtra) ? [{ label: __('Faturaya eklenecek giderler (TL)'), value: money(d.carrierExtra) }] : []),
      { label: __('Fatura'), value: !d.billId ? __('Bekleniyor') : d.billedAmount === null ? __('Taslak') : d.billNo || __('Kesinleşti') },
      ...(d.billedAmount === null ? [] : [{ label: __('Faturalanan (TL)'), value: money(d.billedAmount) }]),
    ],
    difference: differs ? __('Fatura anlaşılandan {amount} TL farklı; maliyet ve kâr fatura tutarından hesaplandı.', { amount: money(String(Math.abs(Number(d.billedAmount) - Number(agreed)).toFixed(2))) }) : '',
    choices: choices.map((c) => ({ value: c.id, label: c.label })),
    values: linking ?? { billId: '', amount: '' },
    canUnlink: d.billLinked && canBill,
  }
}

interface AdvanceValues {
  amount: string
  date: string
  accountId: string
  note: string
}
const ADVANCE_STATES = translated({ open: ['Ödenecek', 'warning'], paid: ['Ödendi', 'success'], cancelled: ['İptal', 'danger'], unknown: ['Görülemiyor', 'neutral'] } as const)

/** Seferin avansları, hesabı ve avans verme formu */
async function advanceScreen(ctx: HttpRequestContext, d: TripDetailDto | undefined, given: AdvanceValues | undefined) {
  if (!d) return null
  const [data, canAdvance, canOpen] = await Promise.all([ctx.queries.ask(GetTripAdvances, { id: d.id }), ctx.can('logistics.trip.advance'), ctx.can('finance.payment.read')])
  const carrier = d.source === 'carrier'
  const wanted = canAdvance && d.status !== 'cancelled'
  const accounts = carrier && wanted ? await ctx.queries.ask(ListAdvanceAccounts, {}) : []
  const canGive = wanted && (!carrier || accounts.length > 0)
  if (!data.rows.length && !wanted) return null
  const balance = Number(data.balance)
  const left = money(String(Math.abs(balance)))
  return {
    carrier,
    canGive,
    failed: !!given,
    total: money(data.total),
    rows: data.rows.map((a) => ({
      id: a.id,
      date: dmy(a.date),
      note: a.note,
      amount: money(a.amount),
      badge: { text: ADVANCE_STATES[a.state][0], variant: ADVANCE_STATES[a.state][1] },
      href: a.paymentId && canOpen && a.state !== 'cancelled' && a.state !== 'unknown' ? `/finance/payments/${a.paymentId}` : '',
      canWithdraw: canAdvance && a.state !== 'paid',
    })),
    facts: carrier
      ? [
          { label: __('Nakliyeciye ödenecek (KDV hariç, TL)'), value: money(data.against) },
          { label: balance > 0 ? __('Fazla ödenen (TL)') : __('Avans düşülünce kalan (TL)'), value: left },
        ]
      : [
          { label: __('Şoförün avanstan harcadığı (TL)'), value: money(data.against) },
          { label: balance < 0 ? __('Şoföre ödenecek (TL)') : __('Şoförün iade edeceği (TL)'), value: left },
        ],
    hint: carrier
      ? __('Finansta nakliyeci adına avans ödemesi taslağı açılır; finans kesinleştirince ödenmiş olur. Fatura gelince avans finansta faturadan düşülür.')
      : __('Finansta şoför adına ödeme talebi açılır. Şoförün avanstan yaptığı harcamayı giderlerde "Şoför, avansından" seçerek yazın; kalan burada görünür. İadeyi finansta kasa fişiyle, karşılığını "Personel avansı" seçerek girin.'),
    accounts,
    noAccount: wanted && !canGive,
    values: given ?? { amount: '', date: localDate(new Date()), accountId: '', note: '' },
    giveUrl: ctx.url(`${PREFIX}.advance`, { id: d.id }),
    withdrawUrl: ctx.url(`${PREFIX}.withdraw-advance`, { id: d.id }),
  }
}

/** Belge denetimi, şoför bağlantısı ve nakliyeci faturası */
async function extras(ctx: HttpRequestContext, d: TripDetailDto | undefined, linking?: BillValues) {
  if (!d) return { problems: [], passed: [], figs: [], bill: null, route: null, mapSettings: '', driverLink: null, canBill: false, related: [] }
  const [checks, route, canDocument, canUpdate, canBill, canOpenBill, canSettings] = await Promise.all([ctx.queries.ask(GetTripChecks, { id: d.id }), ctx.queries.ask(GetTripRoute, { id: d.id }), ctx.can('logistics.document.create'), ctx.can('logistics.trip.update'), ctx.can('logistics.trip.bill'), ctx.can('finance.vendor-bill.read'), ctx.can('logistics.settings.manage')])
  const url = d.token && canUpdate && (d.status === 'planned' || d.status === 'on_road') ? ctx.fullUrl('driver.show', { token: d.token }) : ''
  const fine = checks.filter((c) => c.state === 'ok')
  return {
    bill: await billOf(ctx, d, linking),
    figs: [
      { label: __('Satış (TL)'), value: money(d.revenue ?? '0') },
      { label: __('Maliyet (TL)'), value: money(d.cost ?? '0') },
      { label: __('Kâr (TL)'), value: money(d.profit ?? '0') },
    ],
    route: route.points.length ? routeScreen(route) : null,
    // Harita anahtarı girilmemişse ayarı açabilen kullanıcıya gösterilir.
    mapSettings: canSettings && route.mapUrls.length && !route.embedUrl ? ctx.url('settings.show') : '',
    passed: fine.map((c) => ({ label: c.label, value: c.detail })),
    problems: checks.filter((c) => c.state !== 'ok').map((c) => ({
      label: c.label,
      detail: c.detail,
      badge: { text: CHECKS[c.state][0], variant: CHECKS[c.state][1] },
      add: c.document && canDocument && c.state !== 'ok' ? `${ctx.url('documents.new')}?${new URLSearchParams({ ...c.document })}` : '',
    })),
    driverLink: url ? { url, share: `https://wa.me/?text=${encodeURIComponent(__('{number} seferinin bilgileri ve bildirim sayfası: {url}', { number: d.number, url }))}` } : null,
    canBill: canBill && d.source === 'carrier' && !d.billId && d.status !== 'cancelled',
    related: d.billId && canOpenBill ? [{ text: __('Nakliyeci faturasını aç'), icon: 'ti ti-file-invoice', href: `/finance/bills/${d.billId}` }] : [],
  }
}

/** Tehlikeli madde taşıyan seferin U-ETDS'ye yazılacak bilgileri; tehlikeli madde yoksa null */
async function hazardScreen(ctx: HttpRequestContext, d: TripDetailDto | undefined) {
  if (!d || d.status === 'cancelled' || !(await ctx.can('logistics.order.read'))) return null
  const orders = (await ctx.queries.ask(ListOrders, {})).filter((o) => o.tripId === d.id && o.unNo)
  if (!orders.length) return null
  return {
    number: d.uetdsNo,
    editable: await ctx.can('logistics.trip.update'),
    facts: [
      { label: __('Plaka'), value: d.plate || __('Girilmedi') },
      ...orders.map((o) => ({ label: o.number, value: [`UN ${o.unNo}`, o.cargo, o.weightKg ? `${amountText(o.weightKg, { min: 0 })} kg` : '', `${o.loadPlace} - ${o.unloadPlace}`, o.receiver].filter(Boolean).join(' · ') })),
    ],
  }
}

async function form(
  ctx: HttpRequestContext,
  record: TripDetailDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string; asking?: { id: TransitionId; values: Record<string, string> }; linking?: BillValues; advance?: AdvanceValues },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [fleetVehicleChoices, fleetDriverChoices, carrierChoices, carrierVehicleChoices, carrierDriverChoices, baseUserChoices, financeVendorBillChoices] = await Promise.all([fleetVehicleOptions(ctx), fleetDriverOptions(ctx), carrierOptions(ctx), carrierVehicleOptions(ctx), carrierDriverOptions(ctx), baseUserOptions(ctx), financeVendorBillOptions(ctx)])
  const open = !record || (TripMachine.editable as readonly string[]).includes(record.status)
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  const editable = record ? canUpdate && open : canCreate
  const panels = record ? await ctx.panels(TripPanel, { tripId: record.id, status: record.status }) : []
  return respond.view(
    'logistics::trips/form',
    {
      record: record ?? null,
      title: record ? record.plate : __('Yeni sefer'),
      number: record ? record.number : '',
      values,
      options: {
        source: TripSourceOptions,
        vehicleId: withCurrent(fleetVehicleChoices, values.vehicleId),
        driverId: withCurrent(fleetDriverChoices, values.driverId),
        carrierId: withCurrent(carrierChoices, values.carrierId),
        carrierVehicleId: withCurrent(carrierVehicleChoices, values.carrierVehicleId),
        carrierDriverId: withCurrent(carrierDriverChoices, values.carrierDriverId),
        managerId: withCurrent(withMe(ctx, baseUserChoices), values.managerId),
      },
      editable,
      lines: await lineScreen(ctx, values.lines ?? [], record?.lines ?? [], editable),
      totals: record ? { rows: [], grand: { label: __('Giderler'), value: money(record.amountTotal) } } : null,
      system: record ? { plate: record.plate, revenue: money(record.revenue), cost: money(record.cost), profit: money(record.profit), departedOn: dmy(record.departedOn), completedOn: dmy(record.completedOn), billId: optionLabel(financeVendorBillChoices, record.billId), cancelReason: record.cancelReason } : {},
      asking: null,
      askValues: record ? askValues(record) : {},
      deletable: !!record && canDelete && record.status === TripMachine.initial,
      ...flow,
      ...(await extras(ctx, record, extra.linking)),
      hazard: await hazardScreen(ctx, record),
      position: record?.position ? { at: dateTimeText(record.position.at), href: positionUrl(record.position) } : null,
      instructionUrl: record && record.status !== 'cancelled' ? ctx.url(`${PREFIX}.instruction`, { id: record.id }) : '',
      advances: await advanceScreen(ctx, record, extra.advance),
      panels,
      ...extra,
      links: {
        index: ctx.url(`${PREFIX}.index`),
        action: record ? ctx.url(`${PREFIX}.update`, { id: record.id }) : ctx.url(`${PREFIX}.store`),
        remove: record ? ctx.url(`${PREFIX}.delete`, { id: record.id }) : '',
        bill: record ? ctx.url(`${PREFIX}.bill`, { id: record.id }) : '',
        linkBill: record ? ctx.url(`${PREFIX}.link-bill`, { id: record.id }) : '',
        unlinkBill: record ? ctx.url(`${PREFIX}.unlink-bill`, { id: record.id }) : '',
        renewLink: record ? ctx.url(`${PREFIX}.renew-link`, { id: record.id }) : '',
        act: (t: string) => (record ? ctx.url(`${PREFIX}.${t}`, { id: record.id }) : ''),
      },
    },
    status
  )
}

const valuesOf = (d: TripDetailDto): Values => ({
  source: d.source ?? '',
  vehicleId: d.vehicleId ?? '',
  driverId: d.driverId ?? '',
  carrierId: d.carrierId ?? '',
  purchaseAmount: d.purchaseAmount ?? '',
  carrierVehicleId: d.carrierVehicleId ?? '',
  carrierDriverId: d.carrierDriverId ?? '',
  departsOn: d.departsOn ?? '',
  returnsOn: d.returnsOn ?? '',
  managerId: d.managerId ?? '',
  notes: d.notes,
  lines: lineValues(d.lines),
})

const read = (ctx: HttpRequestContext): Values => ({
  source: str(ctx.body.source),
  vehicleId: str(ctx.body.vehicleId),
  driverId: str(ctx.body.driverId),
  carrierId: str(ctx.body.carrierId),
  purchaseAmount: str(ctx.body.purchaseAmount),
  carrierVehicleId: str(ctx.body.carrierVehicleId),
  carrierDriverId: str(ctx.body.carrierDriverId),
  departsOn: str(ctx.body.departsOn),
  returnsOn: str(ctx.body.returnsOn),
  managerId: str(ctx.body.managerId),
  notes: str(ctx.body.notes),
  lines: readLines(ctx),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.source ? { source: v.source } : {}),
    ...(v.vehicleId ? { vehicleId: v.vehicleId } : {}),
    ...(v.driverId ? { driverId: v.driverId } : {}),
    ...(v.carrierId ? { carrierId: v.carrierId } : {}),
    ...(v.purchaseAmount ? { purchaseAmount: v.purchaseAmount } : {}),
    ...(v.carrierVehicleId ? { carrierVehicleId: v.carrierVehicleId } : {}),
    ...(v.carrierDriverId ? { carrierDriverId: v.carrierDriverId } : {}),
    ...(v.departsOn ? { departsOn: v.departsOn } : {}),
    ...(v.returnsOn ? { returnsOn: v.returnsOn } : {}),
    ...(v.managerId ? { managerId: v.managerId } : {}),
    notes: v.notes,
    lines: lineInputs(v.lines),
  }) as TripDocumentInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (ctx: HttpRequestContext): Partial<Values> => ({
  source: 'own',
  departsOn: localDate(new Date()),
  managerId: ctx.userId ?? '',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(ctx), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateTrip, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetTrip, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetTrip, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateTrip, {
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
  const record = await ctx.queries.ask(GetTrip, { id: ctx.params.id! })
  return respond.view('logistics::trips/delete', {
    record,
    title: record.plate,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

/** Kayıt sayfası, yapılamayan işlemin hatasıyla */
export const failed = (ctx: HttpRequestContext, record: TripDetailDto, failure: FormFailure) => form(ctx, record, valuesOf(record), { failure }, 422)

/** Süreç düğmesi: durum geçişi komutunu çalıştırır; hata kayıt sayfasında gösterilir. */
export function act(transition: TransitionId) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const record = await ctx.queries.ask(GetTrip, { id: ctx.params.id! })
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

/** Nakliyeciyle anlaşılan tutardan satıcı faturası taslağı açar. */
export async function bill(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetTrip, { id: ctx.params.id! })
  try {
    const { billId } = await ctx.commands.dispatch(CreateTripBill, { id: record.id, version: Number(ctx.body.version) || record.version })
    return respond.redirect((await ctx.can('finance.vendor-bill.read')) ? `/finance/bills/${billId}` : `${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}

/** Nakliyecinin kestiği, finansta duran faturayı sefere bağlar. */
export async function linkBill(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetTrip, { id: ctx.params.id! })
  const linking = { billId: str(ctx.body.billId), amount: str(ctx.body.amount).trim() }
  try {
    await ctx.commands.dispatch(LinkTripBill, { id: record.id, version: Number(ctx.body.version) || record.version, billId: linking.billId, ...(linking.amount ? { amount: linking.amount } : {}) })
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, record, valuesOf(record), { failure: formFailure(error), linking }, 422)
  }
}

/** Şoföre ya da nakliyeciye avans: finansta talep ya da ödeme taslağı açılır. */
export async function giveAdvance(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetTrip, { id: ctx.params.id! })
  const advance = { amount: str(ctx.body.amount).trim(), date: str(ctx.body.date), accountId: str(ctx.body.accountId), note: str(ctx.body.note) }
  try {
    await ctx.commands.dispatch(GiveTripAdvance, { id: record.id, amount: advance.amount, note: advance.note, ...(advance.date ? { date: advance.date } : {}), ...(advance.accountId ? { accountId: advance.accountId } : {}) })
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, record, valuesOf(record), { failure: formFailure(error), advance }, 422)
  }
}

export async function withdrawAdvance(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetTrip, { id: ctx.params.id! })
  try {
    await ctx.commands.dispatch(WithdrawTripAdvance, { id: record.id, advanceId: str(ctx.body.advanceId) })
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}

export async function unlinkBill(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetTrip, { id: ctx.params.id! })
  try {
    await ctx.commands.dispatch(UnlinkTripBill, { id: record.id, version: Number(ctx.body.version) || record.version })
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}

export async function renewLink(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetTrip, { id: ctx.params.id! })
  try {
    const renewed = await ctx.commands.dispatch(RenewTripLink, { id: record.id })
    return form(ctx, renewed, valuesOf(renewed), { saved: __('Bağlantı yenilendi. Önceki adres artık açılmaz.') })
  } catch (error) {
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteTrip, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetTrip, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
