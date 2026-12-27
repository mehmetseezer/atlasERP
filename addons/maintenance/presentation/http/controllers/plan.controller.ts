/** Bakım · Bakım planları: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, dateText, numberLocale } from '@atlas/kernel'
import { pageGrid, pageRequest, processSteps, respond, stateTone, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreatePlan,
  DeletePlan,
  GetPlan,
  PagePlans,
  UpdatePlan,
  PausePlan,
  ResumePlan,
  PlanMachine,
  RunPlans,
  PlanBasisOptions,
  PlanIntervalUnitOptions,
  PlanPriorityOptions,
  ListEquipmentList,
  ListMeters,
  ListChecklists,
  ListTeams,
  ListPlanLinkChoices,
  PlanPanel,
  type PlanDetailDto,
  type PlanDocumentInput,
} from '../../../contracts/index.ts'
import { lineInputs, lineScreen, lineValues, readLines, type LineValues } from './plan-line.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'plans'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('maintenance.plan.create'), ctx.can('maintenance.plan.update'), ctx.can('maintenance.plan.delete')])
const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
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

const equipmentOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListEquipmentList, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const meterOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListMeters, {})).map((d) => ({ value: d.id, label: d.name || d.id }))
  )
const checklistOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListChecklists, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const teamOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListTeams, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListPlanLinkChoices, { source: 'baseUser' }))
const statusLabel = (id: string) => PlanMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS = {
  'pause': PausePlan,
  'resume': ResumePlan,
} as const
type TransitionId = keyof typeof TRANSITIONS

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: PlanDetailDto) {
  const allowed = await Promise.all(PlanMachine.transitions.map((t) => ctx.can(`maintenance.plan.${t.id}`)))
  return {
    steps: processSteps(PlanMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(PlanMachine, record.status) },
    actions: PlanMachine.transitions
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
  const [canExport] = await Promise.all([ctx.can('maintenance.plan.export')])
  return [
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, equipmentChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    equipmentOptions(ctx),
  ])
  const fields = [
    { value: 'name', label: __('Ad') },
    { value: 'equipmentId', label: __('Ekipman'), options: equipmentChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PagePlans, { grid })
  return respond.view('maintenance::plans/index', {
    canCreate,
    canRun: await ctx.can('maintenance.plan.run'),
    ran: str(ctx.query.ran),
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.name, optionLabel(equipmentChoices, d.equipmentId), optionLabel(PlanBasisOptions, d.basis), d.intervalCount === null ? '' : String(d.intervalCount), optionLabel(PlanIntervalUnitOptions, d.intervalUnit), dmy(d.nextDueOn), statusLabel(d.status)],
      tone: stateTone(PlanMachine, d.status),
    })),
    links: { create: ctx.url(`${PREFIX}.new`), run: ctx.url(`${PREFIX}.run`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

/** Günü ya da eşiği gelen planların iş emirlerini hemen açar. */
export async function run(ctx: HttpRequestContext): Promise<HttpResponse> {
  const { opened } = await ctx.commands.dispatch(RunPlans, {})
  return respond.redirect(`${ctx.url(`${PREFIX}.index`)}?ran=${opened.length}`)
}

interface Values {
  name: string
  equipmentId: string
  basis: string
  intervalCount: string
  intervalUnit: string
  nextDueOn: string
  meterId: string
  meterInterval: string
  nextDueMeter: string
  checklistId: string
  teamId: string
  technicianId: string
  priority: string
  estimatedMinutes: string
  stopsEquipment: string
  notes: string
  lines: LineValues[]
}

async function form(
  ctx: HttpRequestContext,
  record: PlanDetailDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [equipmentChoices, meterChoices, checklistChoices, teamChoices, baseUserChoices] = await Promise.all([equipmentOptions(ctx), meterOptions(ctx), checklistOptions(ctx), teamOptions(ctx), baseUserOptions(ctx)])
  const open = !record || (PlanMachine.editable as readonly string[]).includes(record.status)
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  const editable = record ? canUpdate && open : canCreate
  const panels = record ? await ctx.panels(PlanPanel, { planId: record.id, status: record.status }) : []
  return respond.view(
    'maintenance::plans/form',
    {
      record: record ?? null,
      title: record ? record.name : __('Yeni bakım planı'),
      number: record ? record.name : '',
      values,
      options: {
        equipmentId: withCurrent(equipmentChoices, values.equipmentId),
        basis: PlanBasisOptions,
        intervalUnit: PlanIntervalUnitOptions,
        meterId: withCurrent(meterChoices, values.meterId),
        checklistId: withCurrent(checklistChoices, values.checklistId),
        teamId: withCurrent(teamChoices, values.teamId),
        technicianId: withCurrent(baseUserChoices, values.technicianId),
        priority: PlanPriorityOptions,
      },
      editable,
      lines: await lineScreen(ctx, values.lines ?? [], record?.lines ?? [], editable),
      system: record ? { lastDoneOn: dmy(record.lastDoneOn), lastDoneMeter: num(record.lastDoneMeter) } : {},
      deletable: !!record && canDelete && record.status === PlanMachine.initial,
      ...flow,
      panels,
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

const valuesOf = (d: PlanDetailDto): Values => ({
  name: d.name,
  equipmentId: d.equipmentId ?? '',
  basis: d.basis ?? '',
  intervalCount: d.intervalCount === null ? '' : String(d.intervalCount),
  intervalUnit: d.intervalUnit ?? '',
  nextDueOn: d.nextDueOn ?? '',
  meterId: d.meterId ?? '',
  meterInterval: d.meterInterval ?? '',
  nextDueMeter: d.nextDueMeter ?? '',
  checklistId: d.checklistId ?? '',
  teamId: d.teamId ?? '',
  technicianId: d.technicianId ?? '',
  priority: d.priority ?? '',
  estimatedMinutes: d.estimatedMinutes === null ? '' : String(d.estimatedMinutes),
  stopsEquipment: d.stopsEquipment ? 'true' : '',
  notes: d.notes,
  lines: lineValues(d.lines),
})

const read = (ctx: HttpRequestContext): Values => ({
  name: str(ctx.body.name),
  equipmentId: str(ctx.body.equipmentId),
  basis: str(ctx.body.basis),
  intervalCount: str(ctx.body.intervalCount),
  intervalUnit: str(ctx.body.intervalUnit),
  nextDueOn: str(ctx.body.nextDueOn),
  meterId: str(ctx.body.meterId),
  meterInterval: str(ctx.body.meterInterval),
  nextDueMeter: str(ctx.body.nextDueMeter),
  checklistId: str(ctx.body.checklistId),
  teamId: str(ctx.body.teamId),
  technicianId: str(ctx.body.technicianId),
  priority: str(ctx.body.priority),
  estimatedMinutes: str(ctx.body.estimatedMinutes),
  stopsEquipment: flag(ctx.body.stopsEquipment) ? 'true' : '',
  notes: str(ctx.body.notes),
  lines: readLines(ctx),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    name: v.name,
    ...(v.equipmentId ? { equipmentId: v.equipmentId } : {}),
    ...(v.basis ? { basis: v.basis } : {}),
    ...(v.intervalCount ? { intervalCount: Number(v.intervalCount) } : {}),
    ...(v.intervalUnit ? { intervalUnit: v.intervalUnit } : {}),
    ...(v.nextDueOn ? { nextDueOn: v.nextDueOn } : {}),
    ...(v.meterId ? { meterId: v.meterId } : {}),
    ...(v.meterInterval ? { meterInterval: v.meterInterval } : {}),
    ...(v.nextDueMeter ? { nextDueMeter: v.nextDueMeter } : {}),
    ...(v.checklistId ? { checklistId: v.checklistId } : {}),
    ...(v.teamId ? { teamId: v.teamId } : {}),
    ...(v.technicianId ? { technicianId: v.technicianId } : {}),
    ...(v.priority ? { priority: v.priority } : {}),
    ...(v.estimatedMinutes ? { estimatedMinutes: Number(v.estimatedMinutes) } : {}),
    stopsEquipment: v.stopsEquipment === 'true',
    notes: v.notes,
    lines: lineInputs(v.lines),
  }) as PlanDocumentInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  basis: 'calendar',
  intervalUnit: 'month',
  priority: 'normal',
  stopsEquipment: 'true',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreatePlan, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetPlan, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetPlan, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdatePlan, {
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
  const record = await ctx.queries.ask(GetPlan, { id: ctx.params.id! })
  return respond.view('maintenance::plans/delete', {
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
    const record = await ctx.queries.ask(GetPlan, { id: ctx.params.id! })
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
    await ctx.commands.dispatch(DeletePlan, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetPlan, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
