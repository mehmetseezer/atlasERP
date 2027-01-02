/** Filo · Araçlar: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, dateText } from '@atlas/kernel'
import { pageGrid, pageRequest, processSteps, respond, stateTone, type CommandDefinition, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateVehicle,
  DeleteVehicle,
  GetVehicle,
  PageVehicles,
  UpdateVehicle,
  ServiceVehicle,
  ActivateVehicle,
  DeactivateVehicle,
  SellVehicle,
  VehicleMachine,
  VehicleFuelTypeOptions,
  VehicleUsageOptions,
  VehicleOwnershipOptions,
  ListVehicleModels,
  ListDrivers,
  ListVehicleLinkChoices,
  GetVehicleLinked,
  GetVehicleCustomFields,
  VehiclePanel,
  type VehicleDto,
  type VehicleInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import { outsideOptions } from '../outside.ts'

const PREFIX = 'vehicles'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('fleet.vehicle.create'), ctx.can('fleet.vehicle.update'), ctx.can('fleet.vehicle.delete')])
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

const vehicleModelOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListVehicleModels, {})).map((d) => ({ value: d.id, label: d.name || d.id }))
  )
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListVehicleLinkChoices, { source: 'baseUser' }))
const driverOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListDrivers, {})).map((d) => ({ value: d.id, label: d.name || d.id }))
  )
const statusLabel = (id: string) => VehicleMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS: Readonly<Record<(typeof VehicleMachine.transitions)[number]['id'], CommandDefinition<{ readonly id: string; readonly version: number }, VehicleDto>>> = {
  'service': ServiceVehicle,
  'activate': ActivateVehicle,
  'deactivate': DeactivateVehicle,
  'sell': SellVehicle,
}
type TransitionId = keyof typeof TRANSITIONS
/** Düğmenin iletişim kutusunda sorduğu alanlar */
const ASKS: Readonly<Partial<Record<TransitionId, readonly string[]>>> = {
  'sell': ['soldOn'],
}
/** Kutunun açılıştaki değerleri kaydın bugünkü değerleridir. */
const askValues = (d: VehicleDto): Record<string, string> => ({
  soldOn: d.soldOn ?? '',
})

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: VehicleDto) {
  const allowed = await Promise.all(VehicleMachine.transitions.map((t) => ctx.can(`fleet.vehicle.${t.id}`)))
  return {
    steps: processSteps(VehicleMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(VehicleMachine, record.status) },
    actions: VehicleMachine.transitions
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
  const [canExport] = await Promise.all([ctx.can('fleet.vehicle.export')])
  return [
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
  const { definitions } = await ctx.queries.ask(GetVehicleCustomFields, {})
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
  const { definitions, values } = await ctx.queries.ask(GetVehicleCustomFields, id ? { id } : {})
  const errors = Object.fromEntries(Object.entries(failure?.fields ?? {}).flatMap(([path, message]) => (path.startsWith('custom.') ? [[path.slice(7), message]] : [])))
  return { definitions, values: given ?? values, errors }
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, vehicleModelChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    vehicleModelOptions(ctx),
  ])
  const fields = [
    { value: 'plate', label: __('Plaka') },
    { value: 'modelId', label: __('Marka ve model'), options: vehicleModelChoices },
    { value: 'vin', label: __('Şasi no') },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageVehicles, { grid })
  return respond.view('fleet::vehicles/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.plate, optionLabel(vehicleModelChoices, d.modelId), d.year === null ? '' : String(d.year), optionLabel(VehicleFuelTypeOptions, d.fuelType), optionLabel(VehicleUsageOptions, d.usage), d.vin, statusLabel(d.status)],
      tone: stateTone(VehicleMachine, d.status),
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  plate: string
  modelId: string
  year: string
  capacityKg: string
  fuelType: string
  usage: string
  vin: string
  engineNo: string
  registrationNo: string
  registeredOn: string
  ownership: string
  lessorId: string
  contractStart: string
  contractEnd: string
  monthlyRent: string
  assetId: string
  departmentId: string
  managerId: string
  notes: string
  custom?: Record<string, unknown> | undefined
}

async function form(
  ctx: HttpRequestContext,
  record: VehicleDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string; asking?: { id: TransitionId; values: Record<string, string> } },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [vehicleModelChoices, baseUserChoices, driverChoices] = await Promise.all([vehicleModelOptions(ctx), baseUserOptions(ctx), driverOptions(ctx)])
  const open = !record || (VehicleMachine.editable as readonly string[]).includes(record.status)
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  const panels = record ? await ctx.panels(VehiclePanel, { vehicleId: record.id, status: record.status }) : []
  return respond.view(
    'fleet::vehicles/form',
    {
      record: record ?? null,
      title: record ? optionLabel(vehicleModelChoices, record.modelId) || record.plate : __('Yeni araç'),
      number: record ? record.plate : '',
      values,
      options: {
        modelId: withCurrent(vehicleModelChoices, values.modelId),
        fuelType: VehicleFuelTypeOptions,
        usage: VehicleUsageOptions,
        ownership: VehicleOwnershipOptions,
        managerId: withCurrent(baseUserChoices, values.managerId),
        lessorId: await outsideOptions(ctx, 'partner', values.lessorId),
        assetId: await outsideOptions(ctx, 'asset', values.assetId),
        departmentId: await outsideOptions(ctx, 'department', values.departmentId),
      },
      editable: record ? canUpdate && open : canCreate,
      system: record ? { driverId: optionLabel(driverChoices, record.driverId), driverUserId: optionLabel(baseUserChoices, record.driverUserId), odometer: record.odometer === null ? '' : String(record.odometer), totalKm: record.totalKm === null ? '' : String(record.totalKm), soldOn: dmy(record.soldOn) } : {},
      asking: null,
      askValues: record ? askValues(record) : {},
      deletable: !!record && canDelete && record.status === VehicleMachine.initial,
      ...flow,
      linked: record ? await ctx.queries.ask(GetVehicleLinked, { id: record.id }) : [],
      panels,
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

const valuesOf = (d: VehicleDto): Values => ({
  plate: d.plate,
  modelId: d.modelId ?? '',
  year: d.year === null ? '' : String(d.year),
  capacityKg: d.capacityKg === null ? '' : String(d.capacityKg),
  fuelType: d.fuelType ?? '',
  usage: d.usage ?? '',
  vin: d.vin,
  engineNo: d.engineNo,
  registrationNo: d.registrationNo,
  registeredOn: d.registeredOn ?? '',
  ownership: d.ownership ?? '',
  lessorId: d.lessorId,
  contractStart: d.contractStart ?? '',
  contractEnd: d.contractEnd ?? '',
  monthlyRent: d.monthlyRent ?? '',
  assetId: d.assetId,
  departmentId: d.departmentId,
  managerId: d.managerId ?? '',
  notes: d.notes,
})

const read = (ctx: HttpRequestContext): Values => ({
  plate: str(ctx.body.plate),
  modelId: str(ctx.body.modelId),
  year: str(ctx.body.year),
  capacityKg: str(ctx.body.capacityKg),
  fuelType: str(ctx.body.fuelType),
  usage: str(ctx.body.usage),
  vin: str(ctx.body.vin),
  engineNo: str(ctx.body.engineNo),
  registrationNo: str(ctx.body.registrationNo),
  registeredOn: str(ctx.body.registeredOn),
  ownership: str(ctx.body.ownership),
  lessorId: str(ctx.body.lessorId),
  contractStart: str(ctx.body.contractStart),
  contractEnd: str(ctx.body.contractEnd),
  monthlyRent: str(ctx.body.monthlyRent),
  assetId: str(ctx.body.assetId),
  departmentId: str(ctx.body.departmentId),
  managerId: str(ctx.body.managerId),
  notes: str(ctx.body.notes),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    plate: v.plate,
    ...(v.modelId ? { modelId: v.modelId } : {}),
    ...(v.year ? { year: Number(v.year) } : {}),
    ...(v.capacityKg ? { capacityKg: Number(v.capacityKg) } : {}),
    ...(v.fuelType ? { fuelType: v.fuelType } : {}),
    ...(v.usage ? { usage: v.usage } : {}),
    vin: v.vin,
    engineNo: v.engineNo,
    registrationNo: v.registrationNo,
    ...(v.registeredOn ? { registeredOn: v.registeredOn } : {}),
    ...(v.ownership ? { ownership: v.ownership } : {}),
    lessorId: v.lessorId,
    ...(v.contractStart ? { contractStart: v.contractStart } : {}),
    ...(v.contractEnd ? { contractEnd: v.contractEnd } : {}),
    ...(v.monthlyRent ? { monthlyRent: v.monthlyRent } : {}),
    assetId: v.assetId,
    departmentId: v.departmentId,
    ...(v.managerId ? { managerId: v.managerId } : {}),
    notes: v.notes,
    ...(v.custom ? { custom: v.custom } : {}),
  }) as VehicleInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (ctx: HttpRequestContext): Partial<Values> => ({
  managerId: ctx.userId ?? '',
  fuelType: 'diesel',
  usage: 'private',
  ownership: 'owned',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(ctx), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    const record = await ctx.commands.dispatch(CreateVehicle, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetVehicle, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetVehicle, { id: ctx.params.id! })
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    await ctx.commands.dispatch(UpdateVehicle, {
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
  const record = await ctx.queries.ask(GetVehicle, { id: ctx.params.id! })
  return respond.view('fleet::vehicles/delete', {
    record,
    title: record.plate,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

/** Süreç düğmesi: durum geçişi komutunu çalıştırır; hata kayıt sayfasında gösterilir. */
export function act(transition: TransitionId) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const record = await ctx.queries.ask(GetVehicle, { id: ctx.params.id! })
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

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteVehicle, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetVehicle, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
