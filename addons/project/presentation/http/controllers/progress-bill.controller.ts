/** Proje · Hakedişler: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, dateText, numberLocale } from '@atlas/kernel'
import { localDate, pageGrid, pageRequest, processSteps, respond, stateTone, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateProgressBill,
  DeleteProgressBill,
  GetProgressBill,
  PageProgressBills,
  UpdateProgressBill,
  ApproveProgressBill,
  ReopenProgressBill,
  InvoiceProgressBill,
  ProgressBillMachine,
  ListProjects,
  type ProgressBillDto,
  type ProgressBillInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import { afterSave, fromProject, placeOf, tabUrl } from '../place.ts'

const PREFIX = 'progress-bills'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('project.progress-bill.create'), ctx.can('project.progress-bill.update'), ctx.can('project.progress-bill.delete')])
const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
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

const projectOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListProjects, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const statusLabel = (id: string) => ProgressBillMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS = {
  'approve': ApproveProgressBill,
  'reopen': ReopenProgressBill,
  'invoice': InvoiceProgressBill,
} as const
type TransitionId = keyof typeof TRANSITIONS

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: ProgressBillDto) {
  const allowed = await Promise.all(ProgressBillMachine.transitions.map((t) => ctx.can(`project.progress-bill.${t.id}`)))
  return {
    steps: processSteps(ProgressBillMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(ProgressBillMachine, record.status) },
    actions: ProgressBillMachine.transitions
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

/** Onay bandı: bekleyen talebin bağlantısı ya da son reddin nedeni. */
const approvalState = (d: ProgressBillDto) =>
  d.approvalRequestId
    ? { variant: 'info', text: __('Kayıt onay bekliyor.'), href: `/base/approvals/${d.approvalRequestId}` }
    : d.approvalNote
      ? { variant: 'warning', text: d.approvalNote, href: '' }
      : null

/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canExport] = await Promise.all([ctx.can('project.progress-bill.export')])
  return [
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, projectChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    projectOptions(ctx),
  ])
  const fields = [
    { value: 'number', label: __('Hakediş no') },
    { value: 'projectId', label: __('Proje'), options: projectChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageProgressBills, { grid })
  return respond.view('project::progress-bills/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.number, optionLabel(projectChoices, d.projectId), dmy(d.periodEnd), num(d.progressPercent), money(d.contractAmount), money(d.cumulativeAmount), statusLabel(d.status)],
      tone: stateTone(ProgressBillMachine, d.status),
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  projectId: string
  periodEnd: string
  progressPercent: string
  notes: string
}

async function form(
  ctx: HttpRequestContext,
  record: ProgressBillDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [projectChoices] = await Promise.all([projectOptions(ctx)])
  const open = !record || record.status === ProgressBillMachine.initial
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  return respond.view(
    'project::progress-bills/form',
    {
      record: record ?? null,
      title: record ? record.number : __('Yeni hakediş'),
      number: record ? record.number : '',
      values,
      options: {
        projectId: withCurrent(projectChoices, values.projectId),
      },
      editable: record ? canUpdate && open : canCreate,
      system: record ? { contractAmount: money(record.contractAmount), cumulativeAmount: money(record.cumulativeAmount), previousAmount: money(record.previousAmount), thisAmount: money(record.thisAmount), invoiceId: record.invoiceId } : {},
      deletable: !!record && canDelete && open,
      ...flow,
      approval: record ? approvalState(record) : null,
      ...extra,
      place: await placeOf(ctx, values.projectId, 'billing', { route: `${PREFIX}.index`, label: __('Hakedişler') }),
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

const valuesOf = (d: ProgressBillDto): Values => ({
  projectId: d.projectId ?? '',
  periodEnd: d.periodEnd ?? '',
  progressPercent: d.progressPercent ?? '',
  notes: d.notes,
})

const read = (ctx: HttpRequestContext): Values => ({
  projectId: str(ctx.body.projectId),
  periodEnd: str(ctx.body.periodEnd),
  progressPercent: str(ctx.body.progressPercent),
  notes: str(ctx.body.notes),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.projectId ? { projectId: v.projectId } : {}),
    ...(v.periodEnd ? { periodEnd: v.periodEnd } : {}),
    ...(v.progressPercent ? { progressPercent: v.progressPercent } : {}),
    notes: v.notes,
  }) as ProgressBillInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (ctx: HttpRequestContext): Partial<Values> => ({
  projectId: str(ctx.query.projectId),
  periodEnd: localDate(new Date()),
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(ctx), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateProgressBill, inputOf(v))
    return respond.redirect(afterSave(ctx, record.projectId, 'billing', ctx.url(`${PREFIX}.show`, { id: record.id })))
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetProgressBill, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetProgressBill, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateProgressBill, {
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
  const record = await ctx.queries.ask(GetProgressBill, { id: ctx.params.id! })
  return respond.view('project::progress-bills/delete', {
    record,
    title: record.number,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

/** Süreç düğmesi: durum geçişi komutunu çalıştırır; hata kayıt sayfasında gösterilir. */
export function act(transition: TransitionId) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const record = await ctx.queries.ask(GetProgressBill, { id: ctx.params.id! })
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
  const record = await ctx.queries.ask(GetProgressBill, { id: ctx.params.id! })
  try {
    await ctx.commands.dispatch(DeleteProgressBill, { id: ctx.params.id! })
    return respond.redirect(tabUrl(ctx, record.projectId, 'billing'))
  } catch (error) {
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
