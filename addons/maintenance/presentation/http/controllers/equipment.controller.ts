/** Bakım · Ekipmanlar: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { pageGrid, pageRequest, processSteps, respond, stateTone, type CommandDefinition, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateEquipment,
  DeleteEquipment,
  GetEquipment,
  PageEquipmentList,
  UpdateEquipment,
  DownEquipment,
  MaintainEquipment,
  UpEquipment,
  RetireEquipment,
  RestoreEquipment,
  EquipmentMachine,
  EquipmentCriticalityOptions,
  ListEquipmentTypes,
  ListEquipmentList,
  ListTeams,
  GetEquipmentCustomFields,
  EquipmentPanel,
  type EquipmentDto,
  type EquipmentInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import { outsideOptions } from '../outside.ts'

const PREFIX = 'equipment-list'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('maintenance.equipment.create'), ctx.can('maintenance.equipment.update'), ctx.can('maintenance.equipment.delete')])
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

const equipmentTypeOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListEquipmentTypes, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const equipmentOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListEquipmentList, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const teamOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListTeams, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const statusLabel = (id: string) => EquipmentMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS: Readonly<Record<(typeof EquipmentMachine.transitions)[number]['id'], CommandDefinition<{ readonly id: string; readonly version: number }, EquipmentDto>>> = {
  'down': DownEquipment,
  'maintain': MaintainEquipment,
  'up': UpEquipment,
  'retire': RetireEquipment,
  'restore': RestoreEquipment,
}
type TransitionId = keyof typeof TRANSITIONS
/** Düğmenin iletişim kutusunda sorduğu alanlar */
const ASKS: Readonly<Partial<Record<TransitionId, readonly string[]>>> = {
  'down': ['downReason'],
}
/** Kutunun açılıştaki değerleri kaydın bugünkü değerleridir. */
const askValues = (d: EquipmentDto): Record<string, string> => ({
  downReason: d.downReason,
})

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: EquipmentDto) {
  const allowed = await Promise.all(EquipmentMachine.transitions.map((t) => ctx.can(`maintenance.equipment.${t.id}`)))
  return {
    steps: processSteps(EquipmentMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(EquipmentMachine, record.status) },
    actions: EquipmentMachine.transitions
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
  const [canReport, canExport] = await Promise.all([ctx.can('maintenance.equipment.report'), ctx.can('maintenance.equipment.export')])
  return [
    ...(canReport ? [{ text: __('Ekipman performansı'), icon: 'ti ti-chart-bar', href: ctx.url(`${PREFIX}.performance`) }] : []),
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
  const { definitions } = await ctx.queries.ask(GetEquipmentCustomFields, {})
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
  const { definitions, values } = await ctx.queries.ask(GetEquipmentCustomFields, id ? { id } : {})
  const errors = Object.fromEntries(Object.entries(failure?.fields ?? {}).flatMap(([path, message]) => (path.startsWith('custom.') ? [[path.slice(7), message]] : [])))
  return { definitions, values: given ?? values, errors }
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, equipmentTypeChoices, equipmentChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    equipmentTypeOptions(ctx),
    equipmentOptions(ctx),
  ])
  const fields = [
    { value: 'code', label: __('Kod') },
    { value: 'name', label: __('Ad') },
    { value: 'typeId', label: __('Tür'), options: equipmentTypeChoices },
    { value: 'parentId', label: __('Üst ekipman'), options: equipmentChoices },
    { value: 'location', label: __('Yer') },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageEquipmentList, { grid })
  return respond.view('maintenance::equipment-list/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.code, d.name, optionLabel(equipmentTypeChoices, d.typeId), optionLabel(equipmentChoices, d.parentId), d.location, optionLabel(EquipmentCriticalityOptions, d.criticality), statusLabel(d.status)],
      tone: stateTone(EquipmentMachine, d.status),
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  code: string
  name: string
  typeId: string
  parentId: string
  location: string
  criticality: string
  teamId: string
  workcenterId: string
  assetId: string
  manufacturer: string
  model: string
  serialNo: string
  commissionedOn: string
  warrantyUntil: string
  notes: string
  custom?: Record<string, unknown> | undefined
}

async function form(
  ctx: HttpRequestContext,
  record: EquipmentDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string; asking?: { id: TransitionId; values: Record<string, string> } },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [equipmentTypeChoices, equipmentChoices, teamChoices] = await Promise.all([equipmentTypeOptions(ctx), equipmentOptions(ctx), teamOptions(ctx)])
  const open = !record || (EquipmentMachine.editable as readonly string[]).includes(record.status)
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  const panels = record ? await ctx.panels(EquipmentPanel, { equipmentId: record.id, status: record.status }) : []
  return respond.view(
    'maintenance::equipment-list/form',
    {
      record: record ?? null,
      title: record ? record.name : __('Yeni ekipman'),
      number: record ? record.code : '',
      values,
      options: {
        typeId: withCurrent(equipmentTypeChoices, values.typeId),
        parentId: withCurrent(equipmentChoices, values.parentId),
        criticality: EquipmentCriticalityOptions,
        teamId: withCurrent(teamChoices, values.teamId),
        workcenterId: await outsideOptions(ctx, 'workcenter', values.workcenterId),
        assetId: await outsideOptions(ctx, 'asset', values.assetId),
      },
      editable: record ? canUpdate && open : canCreate,
      system: record ? { downReason: record.downReason } : {},
      asking: null,
      askValues: record ? askValues(record) : {},
      deletable: !!record && canDelete && record.status === EquipmentMachine.initial,
      ...flow,
      panels,
      customFields: await customSection(ctx, record?.id, values.custom, extra.failure),
      ...extra,
      links: {
        index: ctx.url(`${PREFIX}.index`),
        action: record ? ctx.url(`${PREFIX}.update`, { id: record.id }) : ctx.url(`${PREFIX}.store`),
        remove: record ? ctx.url(`${PREFIX}.delete`, { id: record.id }) : '',
        report: record && record.status !== 'retired' && (await ctx.can('maintenance.request.create')) ? `${ctx.url('requests.new')}?equipmentId=${record.id}` : '',
        act: (t: string) => (record ? ctx.url(`${PREFIX}.${t}`, { id: record.id }) : ''),
      },
    },
    status
  )
}

const valuesOf = (d: EquipmentDto): Values => ({
  code: d.code,
  name: d.name,
  typeId: d.typeId ?? '',
  parentId: d.parentId ?? '',
  location: d.location,
  criticality: d.criticality ?? '',
  teamId: d.teamId ?? '',
  workcenterId: d.workcenterId,
  assetId: d.assetId,
  manufacturer: d.manufacturer,
  model: d.model,
  serialNo: d.serialNo,
  commissionedOn: d.commissionedOn ?? '',
  warrantyUntil: d.warrantyUntil ?? '',
  notes: d.notes,
})

const read = (ctx: HttpRequestContext): Values => ({
  code: str(ctx.body.code),
  name: str(ctx.body.name),
  typeId: str(ctx.body.typeId),
  parentId: str(ctx.body.parentId),
  location: str(ctx.body.location),
  criticality: str(ctx.body.criticality),
  teamId: str(ctx.body.teamId),
  workcenterId: str(ctx.body.workcenterId),
  assetId: str(ctx.body.assetId),
  manufacturer: str(ctx.body.manufacturer),
  model: str(ctx.body.model),
  serialNo: str(ctx.body.serialNo),
  commissionedOn: str(ctx.body.commissionedOn),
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
    ...(v.typeId ? { typeId: v.typeId } : {}),
    ...(v.parentId ? { parentId: v.parentId } : {}),
    location: v.location,
    ...(v.criticality ? { criticality: v.criticality } : {}),
    ...(v.teamId ? { teamId: v.teamId } : {}),
    workcenterId: v.workcenterId,
    assetId: v.assetId,
    manufacturer: v.manufacturer,
    model: v.model,
    serialNo: v.serialNo,
    ...(v.commissionedOn ? { commissionedOn: v.commissionedOn } : {}),
    ...(v.warrantyUntil ? { warrantyUntil: v.warrantyUntil } : {}),
    notes: v.notes,
    ...(v.custom ? { custom: v.custom } : {}),
  }) as EquipmentInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  criticality: 'B',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    const record = await ctx.commands.dispatch(CreateEquipment, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetEquipment, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetEquipment, { id: ctx.params.id! })
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    await ctx.commands.dispatch(UpdateEquipment, {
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
  const record = await ctx.queries.ask(GetEquipment, { id: ctx.params.id! })
  return respond.view('maintenance::equipment-list/delete', {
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
    const record = await ctx.queries.ask(GetEquipment, { id: ctx.params.id! })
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
    await ctx.commands.dispatch(DeleteEquipment, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetEquipment, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
