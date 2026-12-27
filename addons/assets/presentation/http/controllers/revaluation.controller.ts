/** Sabit kıymetler · Yeniden değerlemeler: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, numberLocale } from '@atlas/kernel'
import { pageGrid, pageRequest, processSteps, respond, stateTone, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateRevaluation,
  DeleteRevaluation,
  GetRevaluation,
  GetRevaluationLines,
  PageRevaluations,
  UpdateRevaluation,
  PostRevaluation,
  RevaluationMachine,
  ListClasses,
  RevaluationPanel,
  type RevaluationDto,
  type RevaluationInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'revaluations'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('assets.revaluation.create'), ctx.can('assets.revaluation.update'), ctx.can('assets.revaluation.delete')])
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

const assetClassOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListClasses, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const statusLabel = (id: string) => RevaluationMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS = {
  'post': PostRevaluation,
} as const
type TransitionId = keyof typeof TRANSITIONS

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: RevaluationDto) {
  const allowed = await Promise.all(RevaluationMachine.transitions.map((t) => ctx.can(`assets.revaluation.${t.id}`)))
  return {
    steps: processSteps(RevaluationMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(RevaluationMachine, record.status) },
    actions: RevaluationMachine.transitions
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


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], assetClassChoices] = await Promise.all([
    can(ctx),
    assetClassOptions(ctx),
  ])
  const fields = [
    { value: 'number', label: __('İşlem no') },
    { value: 'period', label: __('Dönem') },
    { value: 'classId', label: __('Kıymet sınıfı'), options: assetClassChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageRevaluations, { grid })
  return respond.view('assets::revaluations/index', {
    canCreate,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.number, d.period, num(d.rate), optionLabel(assetClassChoices, d.classId), money(d.costIncrease), money(d.accumulatedIncrease), statusLabel(d.status)],
      tone: stateTone(RevaluationMachine, d.status),
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  period: string
  rate: string
  classId: string
  notes: string
}

async function form(
  ctx: HttpRequestContext,
  record: RevaluationDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [assetClassChoices] = await Promise.all([assetClassOptions(ctx)])
  const open = !record || record.status === RevaluationMachine.initial
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  const panels = record ? await ctx.panels(RevaluationPanel, { revaluationId: record.id, status: record.status }) : []
  return respond.view(
    'assets::revaluations/form',
    {
      record: record ?? null,
      title: record ? record.period : __('Yeni yeniden değerleme'),
      number: record ? record.number : '',
      values,
      options: {
        classId: withCurrent(assetClassChoices, values.classId),
      },
      editable: record ? canUpdate && open : canCreate,
      lines: record
        ? (await ctx.queries.ask(GetRevaluationLines, { id: record.id })).map((l) => ({
            href: ctx.url('assets.show', { id: l.assetId }),
            code: l.code,
            name: l.name,
            cost: money(l.cost),
            accumulated: money(l.accumulated),
            costIncrease: money(l.costIncrease),
            accumulatedIncrease: money(l.accumulatedIncrease),
          }))
        : [],
      system: record ? { costIncrease: money(record.costIncrease), accumulatedIncrease: money(record.accumulatedIncrease) } : {},
      deletable: !!record && canDelete && open,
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

const valuesOf = (d: RevaluationDto): Values => ({
  period: d.period,
  rate: d.rate ?? '',
  classId: d.classId ?? '',
  notes: d.notes,
})

const read = (ctx: HttpRequestContext): Values => ({
  period: str(ctx.body.period),
  rate: str(ctx.body.rate),
  classId: str(ctx.body.classId),
  notes: str(ctx.body.notes),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    period: v.period,
    ...(v.rate ? { rate: v.rate } : {}),
    ...(v.classId ? { classId: v.classId } : {}),
    notes: v.notes,
  }) as RevaluationInput

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, {}, {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateRevaluation, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetRevaluation, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetRevaluation, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateRevaluation, {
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
  const record = await ctx.queries.ask(GetRevaluation, { id: ctx.params.id! })
  return respond.view('assets::revaluations/delete', {
    record,
    title: record.period,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

/** Süreç düğmesi: durum geçişi komutunu çalıştırır; hata kayıt sayfasında gösterilir. */
export function act(transition: TransitionId) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const record = await ctx.queries.ask(GetRevaluation, { id: ctx.params.id! })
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
    await ctx.commands.dispatch(DeleteRevaluation, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetRevaluation, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
