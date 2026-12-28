/** Proje · Kilometre taşları: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, dateText, numberLocale } from '@atlas/kernel'
import { pageGrid, pageRequest, processSteps, respond, stateTone, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateMilestone,
  DeleteMilestone,
  GetMilestone,
  PageMilestones,
  UpdateMilestone,
  ReachMilestone,
  ReopenMilestone,
  InvoiceMilestone,
  MilestoneMachine,
  ListProjects,
  ListTasks,
  type MilestoneDto,
  type MilestoneInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import { afterSave, fromProject, placeOf, tabUrl } from '../place.ts'

const PREFIX = 'milestones'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('project.milestone.create'), ctx.can('project.milestone.update'), ctx.can('project.milestone.delete')])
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

const projectOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListProjects, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
/** Proje belliyse yalnızca onun görevleri */
const taskOptions = (ctx: HttpRequestContext, projectId?: string): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListTasks, {})).filter((d) => !projectId || d.projectId === projectId).map((d) => ({ value: d.id, label: [d.number, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const statusLabel = (id: string) => MilestoneMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS = {
  'reach': ReachMilestone,
  'reopen': ReopenMilestone,
  'invoice': InvoiceMilestone,
} as const
type TransitionId = keyof typeof TRANSITIONS

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: MilestoneDto) {
  const allowed = await Promise.all(MilestoneMachine.transitions.map((t) => ctx.can(`project.milestone.${t.id}`)))
  return {
    steps: processSteps(MilestoneMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(MilestoneMachine, record.status) },
    actions: MilestoneMachine.transitions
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
  const [canExport] = await Promise.all([ctx.can('project.milestone.export')])
  return [
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, projectChoices, taskChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    projectOptions(ctx),
    taskOptions(ctx),
  ])
  const fields = [
    { value: 'projectId', label: __('Proje'), options: projectChoices },
    { value: 'name', label: __('Kilometre taşı') },
    { value: 'taskId', label: __('Bağlı görev'), options: taskChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageMilestones, { grid })
  return respond.view('project::milestones/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [optionLabel(projectChoices, d.projectId), d.name, dmy(d.dueDate), money(d.amount), optionLabel(taskChoices, d.taskId), dmy(d.reachedOn), statusLabel(d.status)],
      tone: stateTone(MilestoneMachine, d.status),
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  projectId: string
  name: string
  dueDate: string
  amount: string
  taskId: string
  notes: string
}

async function form(
  ctx: HttpRequestContext,
  record: MilestoneDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [projectChoices, taskChoices] = await Promise.all([projectOptions(ctx), taskOptions(ctx, values.projectId)])
  const open = !record || record.status === MilestoneMachine.initial
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  return respond.view(
    'project::milestones/form',
    {
      record: record ?? null,
      title: record ? record.name : __('Yeni kilometre taşı'),
      number: record ? record.name : '',
      values,
      options: {
        projectId: withCurrent(projectChoices, values.projectId),
        taskId: withCurrent(taskChoices, values.taskId),
      },
      editable: record ? canUpdate && open : canCreate,
      system: record ? { reachedOn: dmy(record.reachedOn), invoiceId: record.invoiceId } : {},
      deletable: !!record && canDelete && open,
      ...flow,
      ...extra,
      place: await placeOf(ctx, values.projectId, 'billing', { route: `${PREFIX}.index`, label: __('Kilometre taşları') }),
      returns: fromProject(ctx) ? 'project' : '',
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

const valuesOf = (d: MilestoneDto): Values => ({
  projectId: d.projectId ?? '',
  name: d.name,
  dueDate: d.dueDate ?? '',
  amount: d.amount ?? '',
  taskId: d.taskId ?? '',
  notes: d.notes,
})

const read = (ctx: HttpRequestContext): Values => ({
  projectId: str(ctx.body.projectId),
  name: str(ctx.body.name),
  dueDate: str(ctx.body.dueDate),
  amount: str(ctx.body.amount),
  taskId: str(ctx.body.taskId),
  notes: str(ctx.body.notes),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.projectId ? { projectId: v.projectId } : {}),
    name: v.name,
    ...(v.dueDate ? { dueDate: v.dueDate } : {}),
    ...(v.amount ? { amount: v.amount } : {}),
    ...(v.taskId ? { taskId: v.taskId } : {}),
    notes: v.notes,
  }) as MilestoneInput

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, { projectId: str(ctx.query.projectId) }, {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateMilestone, inputOf(v))
    return respond.redirect(afterSave(ctx, record.projectId, 'billing', ctx.url(`${PREFIX}.show`, { id: record.id })))
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetMilestone, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetMilestone, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateMilestone, {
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
  const record = await ctx.queries.ask(GetMilestone, { id: ctx.params.id! })
  return respond.view('project::milestones/delete', {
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
    const record = await ctx.queries.ask(GetMilestone, { id: ctx.params.id! })
    try {
      await ctx.commands.dispatch(TRANSITIONS[transition], {
        id: record.id,
        version: Number(ctx.body.version) || record.version,
      })
      return respond.redirect(afterSave(ctx, record.projectId, 'billing', ctx.url(`${PREFIX}.show`, { id: record.id })))
    } catch (error) {
      return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
    }
  }
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetMilestone, { id: ctx.params.id! })
  try {
    await ctx.commands.dispatch(DeleteMilestone, { id: ctx.params.id! })
    return respond.redirect(tabUrl(ctx, record.projectId, 'billing'))
  } catch (error) {
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
