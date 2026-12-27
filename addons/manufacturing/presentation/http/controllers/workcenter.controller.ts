/** Üretim · İş merkezleri: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, translated, numberLocale } from '@atlas/kernel'
import { pageGrid, pageRequest, processSteps, respond, stateTone, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateWorkcenter,
  DeleteWorkcenter,
  GetWorkcenter,
  PageWorkcenters,
  UpdateWorkcenter,
  DownWorkcenter,
  MaintainWorkcenter,
  UpWorkcenter,
  CloseWorkcenter,
  WorkcenterMachine,
  WorkcenterWorkWeekOptions,
  ListWorkcenterLinkChoices,
  GetWorkcenterCustomFields,
  WorkcenterPanel,
  type WorkcenterDto,
  type WorkcenterInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'workcenters'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('manufacturing.workcenter.create'), ctx.can('manufacturing.workcenter.update'), ctx.can('manufacturing.workcenter.delete')])
const money = (v: string | null) =>
  v === null ? '' : Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 4 })
const num = (v: string | null) => (v === null ? '' : Number(v).toLocaleString(numberLocale(), { maximumFractionDigits: 4 }))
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

const contactsPartnerOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListWorkcenterLinkChoices, { source: 'contactsPartner' }))
const statusLabel = (id: string) => WorkcenterMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS = {
  'down': DownWorkcenter,
  'maintain': MaintainWorkcenter,
  'up': UpWorkcenter,
  'close': CloseWorkcenter,
} as const
type TransitionId = keyof typeof TRANSITIONS

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: WorkcenterDto) {
  const allowed = await Promise.all(WorkcenterMachine.transitions.map((t) => ctx.can(`manufacturing.workcenter.${t.id}`)))
  return {
    steps: processSteps(WorkcenterMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(WorkcenterMachine, record.status) },
    actions: WorkcenterMachine.transitions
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
  const [canExport] = await Promise.all([ctx.can('manufacturing.workcenter.export')])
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
  const { definitions } = await ctx.queries.ask(GetWorkcenterCustomFields, {})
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
  const { definitions, values } = await ctx.queries.ask(GetWorkcenterCustomFields, id ? { id } : {})
  const errors = Object.fromEntries(Object.entries(failure?.fields ?? {}).flatMap(([path, message]) => (path.startsWith('custom.') ? [[path.slice(7), message]] : [])))
  return { definitions, values: given ?? values, errors }
}


/** Hızlı süzgecin alanları */
const FIELDS = translated([
  { value: 'code', label: 'Kod' },
  { value: 'name', label: 'Ad' },
])

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports] = await Promise.all([
    can(ctx),
    outputs(ctx),
  ])
  const grid = pageRequest(ctx.query, FIELDS)
  const page = await ctx.queries.ask(PageWorkcenters, { grid })
  return respond.view('manufacturing::workcenters/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, FIELDS, (d) => ({
      id: d.id,
      cells: [d.code, d.name, num(d.capacityHours), num(d.efficiency), money(d.costPerHour), optionLabel(WorkcenterWorkWeekOptions, d.workWeek), statusLabel(d.status)],
      tone: stateTone(WorkcenterMachine, d.status),
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  code: string
  name: string
  capacityHours: string
  efficiency: string
  costPerHour: string
  workWeek: string
  supplierId: string
  leadDays: string
  downReason: string
  notes: string
  custom?: Record<string, unknown> | undefined
}

async function form(
  ctx: HttpRequestContext,
  record: WorkcenterDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [contactsPartnerChoices] = await Promise.all([contactsPartnerOptions(ctx)])
  const open = !record || (WorkcenterMachine.editable as readonly string[]).includes(record.status)
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  const panels = record ? await ctx.panels(WorkcenterPanel, { workcenterId: record.id, status: record.status }) : []
  return respond.view(
    'manufacturing::workcenters/form',
    {
      record: record ?? null,
      title: record ? record.name : __('Yeni iş merkezi'),
      number: record ? record.code : '',
      values,
      options: {
        workWeek: WorkcenterWorkWeekOptions,
        supplierId: withCurrent(contactsPartnerChoices, values.supplierId),
      },
      editable: record ? canUpdate && open : canCreate,
      deletable: !!record && canDelete && record.status === WorkcenterMachine.initial,
      ...flow,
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

const valuesOf = (d: WorkcenterDto): Values => ({
  code: d.code,
  name: d.name,
  capacityHours: d.capacityHours ?? '',
  efficiency: d.efficiency ?? '',
  costPerHour: d.costPerHour ?? '',
  workWeek: d.workWeek ?? '',
  supplierId: d.supplierId ?? '',
  leadDays: d.leadDays === null ? '' : String(d.leadDays),
  downReason: d.downReason,
  notes: d.notes,
})

const read = (ctx: HttpRequestContext): Values => ({
  code: str(ctx.body.code),
  name: str(ctx.body.name),
  capacityHours: str(ctx.body.capacityHours),
  efficiency: str(ctx.body.efficiency),
  costPerHour: str(ctx.body.costPerHour),
  workWeek: str(ctx.body.workWeek),
  supplierId: str(ctx.body.supplierId),
  leadDays: str(ctx.body.leadDays),
  downReason: str(ctx.body.downReason),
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
    ...(v.capacityHours ? { capacityHours: v.capacityHours } : {}),
    ...(v.efficiency ? { efficiency: v.efficiency } : {}),
    ...(v.costPerHour ? { costPerHour: v.costPerHour } : {}),
    ...(v.workWeek ? { workWeek: v.workWeek } : {}),
    ...(v.supplierId ? { supplierId: v.supplierId } : {}),
    ...(v.leadDays ? { leadDays: Number(v.leadDays) } : {}),
    downReason: v.downReason,
    notes: v.notes,
    ...(v.custom ? { custom: v.custom } : {}),
  }) as WorkcenterInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  capacityHours: '8',
  efficiency: '100',
  costPerHour: '0',
  workWeek: 'five',
  leadDays: '0',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    const record = await ctx.commands.dispatch(CreateWorkcenter, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetWorkcenter, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetWorkcenter, { id: ctx.params.id! })
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    await ctx.commands.dispatch(UpdateWorkcenter, {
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
  const record = await ctx.queries.ask(GetWorkcenter, { id: ctx.params.id! })
  return respond.view('manufacturing::workcenters/delete', {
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
    const record = await ctx.queries.ask(GetWorkcenter, { id: ctx.params.id! })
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
    await ctx.commands.dispatch(DeleteWorkcenter, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetWorkcenter, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
