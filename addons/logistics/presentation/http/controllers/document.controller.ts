/** Nakliye · Belgeler: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, dateText } from '@atlas/kernel'
import { pageGrid, pageRequest, processSteps, respond, stateTone, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateDocument,
  DeleteDocument,
  GetDocument,
  PageDocuments,
  UpdateDocument,
  ReplaceDocument,
  DocumentMachine,
  DocumentOwnerOptions,
  DocumentTypeOptions,
  ListCarriers,
  ListCarrierVehicles,
  ListCarrierDrivers,
  ListDocumentLinkChoices,
  type DocumentDto,
  type DocumentInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'documents'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('logistics.document.create'), ctx.can('logistics.document.update'), ctx.can('logistics.document.delete')])
const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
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
const fleetVehicleOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListDocumentLinkChoices, { source: 'fleetVehicle' }))
const fleetDriverOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListDocumentLinkChoices, { source: 'fleetDriver' }))
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListDocumentLinkChoices, { source: 'baseUser' }))
const statusLabel = (id: string) => DocumentMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS = {
  'replace': ReplaceDocument,
} as const
type TransitionId = keyof typeof TRANSITIONS

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: DocumentDto) {
  const allowed = await Promise.all(DocumentMachine.transitions.map((t) => ctx.can(`logistics.document.${t.id}`)))
  return {
    steps: processSteps(DocumentMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(DocumentMachine, record.status) },
    actions: DocumentMachine.transitions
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
  const [canExport] = await Promise.all([ctx.can('logistics.document.export')])
  return [
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}

/** Listenin öbür görünümleri */
export function documentViews(ctx: HttpRequestContext, current: 'index' | 'board' | 'calendar') {
  const mine = false
  const href = (name: string, own: boolean) => `${ctx.url(`${PREFIX}.${name}`)}${own ? '?mine=1' : ''}`
  const views = [
    { name: 'index', text: __('Liste'), icon: 'ti ti-list' },
    { name: 'calendar', text: __('Belge takvimi'), icon: 'ti ti-calendar' },
  ]
  return [
    ...views.filter((v) => v.name !== current).map((v) => ({ text: v.text, icon: v.icon, href: href(v.name, mine) })),
  ]
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, carrierChoices, carrierVehicleChoices, carrierDriverChoices, fleetVehicleChoices, fleetDriverChoices, baseUserChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    carrierOptions(ctx),
    carrierVehicleOptions(ctx),
    carrierDriverOptions(ctx),
    fleetVehicleOptions(ctx),
    fleetDriverOptions(ctx),
    baseUserOptions(ctx),
  ])
  const fields = [
    { value: 'carrierId', label: __('Nakliyeci'), options: carrierChoices },
    { value: 'carrierVehicleId', label: __('Dış araç'), options: carrierVehicleChoices },
    { value: 'carrierDriverId', label: __('Dış şoför'), options: carrierDriverChoices },
    { value: 'vehicleId', label: __('Kendi aracımız'), options: fleetVehicleChoices },
    { value: 'driverId', label: __('Kendi sürücümüz'), options: fleetDriverChoices },
    { value: 'documentNo', label: __('Belge no') },
    { value: 'responsibleId', label: __('Takip eden'), options: baseUserChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageDocuments, { grid })
  return respond.view('logistics::documents/index', {
    canCreate,
    views: documentViews(ctx, 'index'),
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [optionLabel(DocumentOwnerOptions, d.owner), optionLabel(DocumentTypeOptions, d.type), optionLabel(carrierChoices, d.carrierId), optionLabel(carrierVehicleChoices, d.carrierVehicleId), optionLabel(carrierDriverChoices, d.carrierDriverId), optionLabel(fleetVehicleChoices, d.vehicleId), optionLabel(fleetDriverChoices, d.driverId), d.documentNo, dmy(d.validTo), optionLabel(baseUserChoices, d.responsibleId), statusLabel(d.status)],
      tone: stateTone(DocumentMachine, d.status),
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  owner: string
  carrierId: string
  carrierVehicleId: string
  carrierDriverId: string
  vehicleId: string
  driverId: string
  type: string
  title: string
  documentNo: string
  validFrom: string
  validTo: string
  responsibleId: string
  notes: string
}

async function form(
  ctx: HttpRequestContext,
  record: DocumentDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [carrierChoices, carrierVehicleChoices, carrierDriverChoices, fleetVehicleChoices, fleetDriverChoices, baseUserChoices] = await Promise.all([carrierOptions(ctx), carrierVehicleOptions(ctx), carrierDriverOptions(ctx), fleetVehicleOptions(ctx), fleetDriverOptions(ctx), baseUserOptions(ctx)])
  const open = !record || record.status === DocumentMachine.initial
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  return respond.view(
    'logistics::documents/form',
    {
      record: record ?? null,
      title: record ? record.title : __('Yeni belge'),
      number: record ? record.number : '',
      values,
      options: {
        owner: DocumentOwnerOptions,
        carrierId: withCurrent(carrierChoices, values.carrierId),
        carrierVehicleId: withCurrent(carrierVehicleChoices, values.carrierVehicleId),
        carrierDriverId: withCurrent(carrierDriverChoices, values.carrierDriverId),
        vehicleId: withCurrent(fleetVehicleChoices, values.vehicleId),
        driverId: withCurrent(fleetDriverChoices, values.driverId),
        type: DocumentTypeOptions,
        responsibleId: withCurrent(withMe(ctx, baseUserChoices), values.responsibleId),
      },
      editable: record ? canUpdate && open : canCreate,
      deletable: !!record && canDelete && open,
      ...flow,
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

const valuesOf = (d: DocumentDto): Values => ({
  owner: d.owner ?? '',
  carrierId: d.carrierId ?? '',
  carrierVehicleId: d.carrierVehicleId ?? '',
  carrierDriverId: d.carrierDriverId ?? '',
  vehicleId: d.vehicleId ?? '',
  driverId: d.driverId ?? '',
  type: d.type ?? '',
  title: d.title,
  documentNo: d.documentNo,
  validFrom: d.validFrom ?? '',
  validTo: d.validTo ?? '',
  responsibleId: d.responsibleId ?? '',
  notes: d.notes,
})

const read = (ctx: HttpRequestContext): Values => ({
  owner: str(ctx.body.owner),
  carrierId: str(ctx.body.carrierId),
  carrierVehicleId: str(ctx.body.carrierVehicleId),
  carrierDriverId: str(ctx.body.carrierDriverId),
  vehicleId: str(ctx.body.vehicleId),
  driverId: str(ctx.body.driverId),
  type: str(ctx.body.type),
  title: str(ctx.body.title),
  documentNo: str(ctx.body.documentNo),
  validFrom: str(ctx.body.validFrom),
  validTo: str(ctx.body.validTo),
  responsibleId: str(ctx.body.responsibleId),
  notes: str(ctx.body.notes),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.owner ? { owner: v.owner } : {}),
    ...(v.carrierId ? { carrierId: v.carrierId } : {}),
    ...(v.carrierVehicleId ? { carrierVehicleId: v.carrierVehicleId } : {}),
    ...(v.carrierDriverId ? { carrierDriverId: v.carrierDriverId } : {}),
    ...(v.vehicleId ? { vehicleId: v.vehicleId } : {}),
    ...(v.driverId ? { driverId: v.driverId } : {}),
    ...(v.type ? { type: v.type } : {}),
    title: v.title,
    documentNo: v.documentNo,
    ...(v.validFrom ? { validFrom: v.validFrom } : {}),
    ...(v.validTo ? { validTo: v.validTo } : {}),
    ...(v.responsibleId ? { responsibleId: v.responsibleId } : {}),
    notes: v.notes,
  }) as DocumentInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (ctx: HttpRequestContext): Partial<Values> => ({
  owner: 'company',
  type: 'other',
  responsibleId: ctx.userId ?? '',
})

const OWNER_FIELD: Readonly<Record<string, keyof Values>> = { carrier: 'carrierId', carrier_vehicle: 'carrierVehicleId', carrier_driver: 'carrierDriverId', vehicle: 'vehicleId', driver: 'driverId' }

/** Seferdeki "Belge ekle" sahibi ve türü adreste gönderir. */
export function create(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [owner, ownerId, type] = [str(ctx.query.owner), str(ctx.query.ownerId), str(ctx.query.type)]
  const field = OWNER_FIELD[owner]
  return form(ctx, undefined, { ...defaults(ctx), ...(field ? { owner, [field]: ownerId } : {}), ...(type ? { type } : {}) }, {})
}

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateDocument, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetDocument, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetDocument, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateDocument, {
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
  const record = await ctx.queries.ask(GetDocument, { id: ctx.params.id! })
  return respond.view('logistics::documents/delete', {
    record,
    title: record.title,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

/** Süreç düğmesi: durum geçişi komutunu çalıştırır; hata kayıt sayfasında gösterilir. */
export function act(transition: TransitionId) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const record = await ctx.queries.ask(GetDocument, { id: ctx.params.id! })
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
    await ctx.commands.dispatch(DeleteDocument, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetDocument, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
