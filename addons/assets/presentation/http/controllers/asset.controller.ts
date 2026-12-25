/** Sabit kıymetler · Sabit kıymetler: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError } from '@atlas/kernel'
import { gridPage, localDate, processSteps, respond, stateTone, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateAsset,
  DeleteAsset,
  GetAsset,
  ListAssets,
  UpdateAsset,
  CommissionAsset,
  AssetMachine,
  AssetMethodOptions,
  ListClasses,
  ListLocations,
  ListAssetLinkChoices,
  GetAssetLinked,
  GetAssetCustomFields,
  GetAssetTimeline,
  AssetPanel,
  GetAssetSchedule,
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
  !value || options.some((o) => o.value === value) ? options : [...options, { value, label: 'Listede olmayan kayıt' }]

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
          title: ready ? t.label : `Bu durumda yapılamaz (şu an: ${statusLabel(record.status)})`,
        }
      }),
  }
}

/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canReport, canExport] = await Promise.all([ctx.can('assets.asset.report'), ctx.can('assets.asset.export')])
  return [
    ...(canReport ? [{ text: 'Sabit kıymet listesi', icon: 'ti ti-chart-bar', href: ctx.url(`${PREFIX}.report-list`) }] : []),
    ...(canExport
      ? [{ text: 'Dışa aktar', icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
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

/** Kaydın geçmişi, ekrandaki biçimiyle */
const timelineOf = async (ctx: HttpRequestContext, id: string) =>
  (await ctx.queries.ask(GetAssetTimeline, { id })).map((e) => ({
    icon: e.icon,
    title: e.title,
    text: [e.by ?? 'Sistem', e.text].filter(Boolean).join(' · '),
    time: new Date(e.at).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' }),
  }))


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [rows, [canCreate], reports, assetClassChoices] = await Promise.all([
    ctx.queries.ask(ListAssets, {}),
    can(ctx),
    outputs(ctx),
    assetClassOptions(ctx),
  ])
  return respond.view('assets::assets/index', {
    canCreate,
    reports,
    ...gridPage(
      ctx.query,
      rows.map((d) => ({
        id: d.id,
        cells: [d.code, d.name, optionLabel(assetClassChoices, d.classId), dmy(d.acquisitionDate), dmy(d.inServiceDate), money(d.acquisitionCost), statusLabel(d.status)],
        tone: stateTone(AssetMachine, d.status),
      })),
      [
        { value: 'code', label: 'Kod', text: (r) => r.cells[0]! },
        { value: 'name', label: 'Ad', text: (r) => r.cells[1]! },
        { value: 'classId', label: 'Sınıf', text: (r) => r.cells[2]! },
      ]
    ),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

/** Amortisman tablosu ekrandaki biçimiyle: kesinleşen ve kalan tutar, dönem satırları */
function scheduleView(lines: readonly DepreciationLineDto[], cost: string) {
  const last = lines.filter((l) => l.status === 'posted').at(-1)
  return {
    accumulated: money(last?.accumulated ?? '0'),
    bookValue: money(last?.bookValue ?? cost),
    rows: lines.map((l) => ({
      period: l.period.split('-').reverse().join('.'),
      amount: money(l.amount),
      accumulated: money(l.accumulated),
      bookValue: money(l.bookValue),
      posted: l.status === 'posted',
    })),
  }
}

/** Faydalı ömür sınıfın önerisinden farklıysa uyarı (iş kuralı 4); kayıt engellenmez. */
async function lifeWarning(ctx: HttpRequestContext, record: AssetDto | undefined): Promise<string> {
  if (!record || record.usefulLifeMonths === null || !(await ctx.can('assets.asset-class.read'))) return ''
  const found = (await ctx.queries.ask(ListClasses, {})).find((c) => c.id === record.classId)
  return found && found.defaultLifeMonths !== record.usefulLifeMonths
    ? `Faydalı ömür (${record.usefulLifeMonths} ay), "${found.name}" sınıfının önerisinden (${found.defaultLifeMonths} ay) farklı.`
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
  locationId: string
  custodianUserId: string
  costCenter: string
  serialNo: string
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
  const panels = record ? await ctx.panels(AssetPanel, { assetId: record.id, status: record.status }) : []
  return respond.view(
    'assets::assets/form',
    {
      record: record ?? null,
      title: record ? record.name : 'Yeni sabit kıymet',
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
      deletable: !!record && canDelete && record.status === AssetMachine.initial,
      ...flow,
      linked: record ? await ctx.queries.ask(GetAssetLinked, { id: record.id }) : [],
      panels,
      schedule: record ? scheduleView(await ctx.queries.ask(GetAssetSchedule, { id: record.id }), record.acquisitionCost) : null,
      warning: await lifeWarning(ctx, record),
      customFields: await customSection(ctx, record?.id, values.custom, extra.failure),
      timeline: record ? await timelineOf(ctx, record.id) : [],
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
  locationId: d.locationId ?? '',
  custodianUserId: d.custodianUserId ?? '',
  costCenter: d.costCenter,
  serialNo: d.serialNo,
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
  locationId: str(ctx.body.locationId),
  custodianUserId: str(ctx.body.custodianUserId),
  costCenter: str(ctx.body.costCenter),
  serialNo: str(ctx.body.serialNo),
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
    ...(v.locationId ? { locationId: v.locationId } : {}),
    ...(v.custodianUserId ? { custodianUserId: v.custodianUserId } : {}),
    costCenter: v.costCenter,
    serialNo: v.serialNo,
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

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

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
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: 'Kaydedildi.' } : {})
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
