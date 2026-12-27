/** Sabit kıymetler · Sabit kıymetler: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, translated } from '@atlas/kernel'
import { localDate, processSteps, respond, stateTone, pageGrid, pageRequest, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateAsset,
  DeleteAsset,
  GetAsset,
  UpdateAsset,
  CommissionAsset,
  AssetMachine,
  AssetMethodOptions,
  ListClasses,
  ListLocations,
  ListAssetLinkChoices,
  GetAssetLinked,
  GetAssetCustomFields,
  AssetPanel,
  GetAssetSchedule,
  GetAssetValues,
  ListImprovements,
  GetAssetsSettings,
  type AssetValuesDto,
  PageAssets,
  type AssetDto,
  type DepreciationLineDto,
  type AssetInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'assets'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('assets.asset.create'), ctx.can('assets.asset.update'), ctx.can('assets.asset.delete')])
const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')
const money = (v: string | null) =>
  v === null ? '' : Number(v).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })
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

const assetClassOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListClasses, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const locationOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListLocations, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListAssetLinkChoices, { source: 'baseUser' }))
const financeVendorBillOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListAssetLinkChoices, { source: 'financeVendorBill' }))
const statusLabel = (id: string) => AssetMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS = {
  'commission': CommissionAsset,
} as const
type TransitionId = keyof typeof TRANSITIONS

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: AssetDto) {
  const allowed = await Promise.all(AssetMachine.transitions.map((t) => ctx.can(`assets.asset.${t.id}`)))
  return {
    steps: processSteps(AssetMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(AssetMachine, record.status) },
    actions: AssetMachine.transitions
      .filter((_t, i) => allowed[i])
      .map((t) => {
        const ready = (t.from as readonly string[]).includes(record.status)
        return {
          id: t.id,
          text: t.label,
          group: t.group,
          disabled: !ready,
          title: ready ? t.label : __('Bu durumda yapılamaz (şu an: {status})', { status: statusLabel(record.status) }),
        }
      }),
  }
}

/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canReport, canExport] = await Promise.all([ctx.can('assets.asset.report'), ctx.can('assets.asset.export')])
  return [
    ...(canReport ? [{ text: __('Sabit kıymet listesi'), icon: 'ti ti-chart-bar', href: ctx.url(`${PREFIX}.report-list`) }] : []),
    { text: __('Etiketler'), icon: 'ti ti-barcode', href: ctx.url(`${PREFIX}.labels`) },
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}

/**
 * Formdan gelen `custom[kod]` değerleri: çoklu seçim liste, diğerleri tek değer (evet/hayırda gizli "false"
 * ile işaretli kutunun son değeri). Şirketin tanımı yoksa gönderilmez.
 */
async function customInput(ctx: HttpRequestContext): Promise<Record<string, unknown> | undefined> {
  const { definitions } = await ctx.queries.ask(GetAssetCustomFields, {})
  if (!definitions.length) return undefined
  const body = ctx.body.custom && typeof ctx.body.custom === 'object' ? (ctx.body.custom as Record<string, unknown>) : {}
  return Object.fromEntries(
    definitions.map((d) => {
      const raw = body[d.code]
      if (d.type === 'multiselect') return [d.code, Array.isArray(raw) ? raw : raw ? [raw] : []]
      return [d.code, Array.isArray(raw) ? raw.at(-1) : (raw ?? null)]
    })
  )
}

async function customSection(ctx: HttpRequestContext, id: string | undefined, given: Record<string, unknown> | undefined, failure: FormFailure | undefined) {
  const { definitions, values } = await ctx.queries.ask(GetAssetCustomFields, id ? { id } : {})
  const errors = Object.fromEntries(Object.entries(failure?.fields ?? {}).flatMap(([path, message]) => (path.startsWith('custom.') ? [[path.slice(7), message]] : [])))
  return { definitions, values: given ?? values, errors }
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, assetClassChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    assetClassOptions(ctx),
  ])
  const fields = [
    { value: 'code', label: __('Kod') },
    { value: 'name', label: __('Ad') },
    { value: 'classId', label: __('Sınıf'), options: assetClassChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageAssets, { grid })
  return respond.view('assets::assets/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.code, d.name, optionLabel(assetClassChoices, d.classId), dmy(d.acquisitionDate), dmy(d.inServiceDate), money(d.acquisitionCost), statusLabel(d.status)],
      tone: stateTone(AssetMachine, d.status),
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

/** Amortisman tablosu ekrandaki biçimiyle: kesinleşen ve kalan tutar, dönem satırları */
function scheduleView(lines: readonly DepreciationLineDto[], values: AssetValuesDto) {
  return {
    accumulated: money(values.accumulated),
    bookValue: money(values.bookValue),
    rows: lines.map((l) => ({
      period: l.period.split('-').reverse().join('.'),
      amount: money(l.amount),
      accumulated: money(l.accumulated),
      bookValue: money(l.bookValue),
      posted: l.status === 'posted',
    })),
  }
}

const EVENTS = translated({
  improvement: { label: 'Değer artışı', route: 'improvements.show' },
  revaluation: { label: 'Yeniden değerleme', route: 'revaluations.show' },
  transfer: { label: 'Transfer', route: 'transfers.show' },
  disposal: { label: 'Elden çıkarma', route: 'disposals.show' },
} as const)

/** Kartın başına gelenler; tamamlanmamış değer artışı taslakları da listelenir ki unutulmasın. */
async function eventView(ctx: HttpRequestContext, id: string, values: AssetValuesDto, locations: readonly Option[], users: readonly Option[]) {
  const name = (options: readonly Option[], v: string | null) => (v ? optionLabel(options, v) || __('Listede olmayan kayıt') : __('boş'))
  const drafts = (await ctx.can('assets.improvement.read')) ? (await ctx.queries.ask(ListImprovements, {})).filter((d) => d.assetId === id && d.status === 'draft') : []
  return [
    ...drafts.map((d) => ({ date: dmy(d.happenedOn), label: __('Değer artışı'), no: d.number, href: ctx.url('improvements.show', { id: d.id }), delta: money(d.amount), detail: d.description, draft: true })),
    ...values.events.map((e) => ({
      date: dmy(e.date),
      label: EVENTS[e.type].label,
      no: e.sourceNo,
      href: ctx.url(EVENTS[e.type].route, { id: e.sourceId }),
      delta: e.costDelta === null ? '' : money(e.costDelta),
      detail: [
        ...(e.rate ? [__('Oran %{replace}, birikmiş amortisman artışı {accumulatedDelta}', { replace: e.rate.replace('.', ','), accumulatedDelta: money(e.accumulatedDelta) })] : []),
        ...(e.toLocationId ? [__('Yer: {fromLocationId} → {toLocationId}', { fromLocationId: name(locations, e.fromLocationId), toLocationId: name(locations, e.toLocationId) })] : []),
        ...(e.toCustodianId ? [__('Sorumlu: {fromCustodianId} → {toCustodianId}', { fromCustodianId: name(users, e.fromCustodianId), toCustodianId: name(users, e.toCustodianId) })] : []),
        ...(e.toCostCenter ? [__('Masraf merkezi: {fromCostCenter} → {toCostCenter}', { fromCostCenter: e.fromCostCenter || __('boş'), toCostCenter: e.toCostCenter })] : []),
        ...(e.note ? [e.note] : []),
      ].join('; '),
      draft: false,
    })),
  ]
}

/** Faydalı ömür sınıfın önerisinden farklıysa uyarı (iş kuralı 4); kayıt engellenmez. */
async function lifeWarning(ctx: HttpRequestContext, record: AssetDto | undefined): Promise<string> {
  if (!record || record.usefulLifeMonths === null || !(await ctx.can('assets.asset-class.read'))) return ''
  const found = (await ctx.queries.ask(ListClasses, {})).find((c) => c.id === record.classId)
  return found && found.defaultLifeMonths !== record.usefulLifeMonths
    ? __('Faydalı ömür ({usefulLifeMonths} ay), "{name}" sınıfının önerisinden ({defaultLifeMonths} ay) farklı.', { usefulLifeMonths: record.usefulLifeMonths, name: found.name, defaultLifeMonths: found.defaultLifeMonths })
    : ''
}

interface Values {
  code: string
  name: string
  classId: string
  acquisitionDate: string
  inServiceDate: string
  acquisitionCost: string
  salvageValue: string
  usefulLifeMonths: string
  method: string
  isPassengerCar: string
  prorata: string
  locationId: string
  custodianUserId: string
  costCenter: string
  serialNo: string
  barcode: string
  vendorBillId: string
  warrantyUntil: string
  notes: string
  custom?: Record<string, unknown> | undefined
}

async function form(
  ctx: HttpRequestContext,
  record: AssetDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [assetClassChoices, locationChoices, baseUserChoices, financeVendorBillChoices] = await Promise.all([assetClassOptions(ctx), locationOptions(ctx), baseUserOptions(ctx), financeVendorBillOptions(ctx)])
  const open = !record || (AssetMachine.editable as readonly string[]).includes(record.status)
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  const assetValues = record ? await ctx.queries.ask(GetAssetValues, { id: record.id }) : undefined
  const panels = record ? await ctx.panels(AssetPanel, { assetId: record.id, status: record.status }) : []
  return respond.view(
    'assets::assets/form',
    {
      record: record ?? null,
      title: record ? record.name : __('Yeni sabit kıymet'),
      number: record ? record.code : '',
      values,
      options: {
        classId: withCurrent(assetClassChoices, values.classId),
        method: AssetMethodOptions,
        locationId: withCurrent(locationChoices, values.locationId),
        custodianUserId: withCurrent(baseUserChoices, values.custodianUserId),
        vendorBillId: withCurrent(financeVendorBillChoices, values.vendorBillId),
      },
      editable: record ? canUpdate && open : canCreate,
      system: record ? { costAdjustment: money(record.costAdjustment), accumulatedAdjustment: money(record.accumulatedAdjustment) } : {},
      deletable: !!record && canDelete && record.status === AssetMachine.initial,
      ...flow,
      linked: record ? await ctx.queries.ask(GetAssetLinked, { id: record.id }) : [],
      panels,
      schedule: record && assetValues ? scheduleView(await ctx.queries.ask(GetAssetSchedule, { id: record.id }), assetValues) : null,
      events: record && assetValues ? await eventView(ctx, record.id, assetValues, locationChoices, baseUserChoices) : [],
      label: record ? ctx.url(`${PREFIX}.labels`) + `?id=${record.id}` : '',
      warning: await lifeWarning(ctx, record),
      customFields: await customSection(ctx, record?.id, values.custom, extra.failure),
      ...extra,
      links: {
        index: ctx.url(`${PREFIX}.index`),
        action: record ? ctx.url(`${PREFIX}.update`, { id: record.id }) : ctx.url(`${PREFIX}.store`),
        remove: record ? ctx.url(`${PREFIX}.delete`, { id: record.id }) : '',
        act: (t: string) => (record ? ctx.url(`${PREFIX}.${t}`, { id: record.id }) : ''),
      },
    },
    status
  )
}

const valuesOf = (d: AssetDto): Values => ({
  code: d.code,
  name: d.name,
  classId: d.classId ?? '',
  acquisitionDate: d.acquisitionDate ?? '',
  inServiceDate: d.inServiceDate ?? '',
  acquisitionCost: d.acquisitionCost ?? '',
  salvageValue: d.salvageValue ?? '',
  usefulLifeMonths: d.usefulLifeMonths === null ? '' : String(d.usefulLifeMonths),
  method: d.method ?? '',
  isPassengerCar: d.isPassengerCar ? 'true' : '',
  prorata: d.prorata ? 'true' : '',
  locationId: d.locationId ?? '',
  custodianUserId: d.custodianUserId ?? '',
  costCenter: d.costCenter,
  serialNo: d.serialNo,
  barcode: d.barcode,
  vendorBillId: d.vendorBillId ?? '',
  warrantyUntil: d.warrantyUntil ?? '',
  notes: d.notes,
})

const read = (ctx: HttpRequestContext): Values => ({
  code: str(ctx.body.code),
  name: str(ctx.body.name),
  classId: str(ctx.body.classId),
  acquisitionDate: str(ctx.body.acquisitionDate),
  inServiceDate: str(ctx.body.inServiceDate),
  acquisitionCost: str(ctx.body.acquisitionCost),
  salvageValue: str(ctx.body.salvageValue),
  usefulLifeMonths: str(ctx.body.usefulLifeMonths),
  method: str(ctx.body.method),
  isPassengerCar: flag(ctx.body.isPassengerCar) ? 'true' : '',
  prorata: flag(ctx.body.prorata) ? 'true' : '',
  locationId: str(ctx.body.locationId),
  custodianUserId: str(ctx.body.custodianUserId),
  costCenter: str(ctx.body.costCenter),
  serialNo: str(ctx.body.serialNo),
  barcode: str(ctx.body.barcode),
  vendorBillId: str(ctx.body.vendorBillId),
  warrantyUntil: str(ctx.body.warrantyUntil),
  notes: str(ctx.body.notes),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    code: v.code,
    name: v.name,
    ...(v.classId ? { classId: v.classId } : {}),
    ...(v.acquisitionDate ? { acquisitionDate: v.acquisitionDate } : {}),
    ...(v.inServiceDate ? { inServiceDate: v.inServiceDate } : {}),
    ...(v.acquisitionCost ? { acquisitionCost: v.acquisitionCost } : {}),
    ...(v.salvageValue ? { salvageValue: v.salvageValue } : {}),
    ...(v.usefulLifeMonths ? { usefulLifeMonths: Number(v.usefulLifeMonths) } : {}),
    ...(v.method ? { method: v.method } : {}),
    isPassengerCar: v.isPassengerCar === 'true',
    prorata: v.prorata === 'true',
    ...(v.locationId ? { locationId: v.locationId } : {}),
    ...(v.custodianUserId ? { custodianUserId: v.custodianUserId } : {}),
    costCenter: v.costCenter,
    serialNo: v.serialNo,
    barcode: v.barcode,
    ...(v.vendorBillId ? { vendorBillId: v.vendorBillId } : {}),
    ...(v.warrantyUntil ? { warrantyUntil: v.warrantyUntil } : {}),
    notes: v.notes,
    ...(v.custom ? { custom: v.custom } : {}),
  }) as AssetInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  acquisitionDate: localDate(new Date()),
  salvageValue: '0',
})

export async function create(ctx: HttpRequestContext): Promise<HttpResponse> {
  // Ayarı görme izni olmayan kullanıcıda düğme kapalı gelir; kaydederken seçimi geçerlidir.
  const prorata = (await ctx.can('assets.settings.manage')) && (await ctx.queries.ask(GetAssetsSettings, {})).prorataAll
  return form(ctx, undefined, { ...defaults(), prorata: prorata ? 'true' : '' }, {})
}

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    const record = await ctx.commands.dispatch(CreateAsset, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetAsset, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetAsset, { id: ctx.params.id! })
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    await ctx.commands.dispatch(UpdateAsset, {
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
  const record = await ctx.queries.ask(GetAsset, { id: ctx.params.id! })
  return respond.view('assets::assets/delete', {
    record,
    title: record.name,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

/** Süreç düğmesi: durum geçişi komutunu çalıştırır; hata kayıt sayfasında gösterilir. */
export function act(transition: TransitionId) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const record = await ctx.queries.ask(GetAsset, { id: ctx.params.id! })
    try {
      await ctx.commands.dispatch(TRANSITIONS[transition], {
        id: record.id,
        version: Number(ctx.body.version) || record.version,
      })
      return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
    } catch (error) {
      return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
    }
  }
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteAsset, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetAsset, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
