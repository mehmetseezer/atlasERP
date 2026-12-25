/** Sabit kıymetler · Amortisman çalıştırmaları: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { Money } from '@atlas/kernel'
import { gridPage, localDate, processSteps, respond, stateTone, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateDepreciationRun,
  DeleteDepreciationRun,
  GetDepreciationRun,
  ListDepreciationRuns,
  UpdateDepreciationRun,
  PostDepreciationRun,
  DepreciationRunMachine,
  GetDepreciationRunTimeline,
  GetDepreciationRunLines,
  type DepreciationRunDto,
  type DepreciationRunInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'depreciation-runs'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('assets.depreciation-run.create'), ctx.can('assets.depreciation-run.update'), ctx.can('assets.depreciation-run.delete')])
const money = (v: string | null) =>
  v === null ? '' : Number(v).toLocaleString('tr-TR', { minimumFractionDigits: 2, maximumFractionDigits: 4 })
const statusLabel = (id: string) => DepreciationRunMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS = {
  'post': PostDepreciationRun,
} as const
type TransitionId = keyof typeof TRANSITIONS

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: DepreciationRunDto) {
  const allowed = await Promise.all(DepreciationRunMachine.transitions.map((t) => ctx.can(`assets.depreciation-run.${t.id}`)))
  return {
    steps: processSteps(DepreciationRunMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(DepreciationRunMachine, record.status) },
    actions: DepreciationRunMachine.transitions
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

/** Kaydın geçmişi, ekrandaki biçimiyle */
const timelineOf = async (ctx: HttpRequestContext, id: string) =>
  (await ctx.queries.ask(GetDepreciationRunTimeline, { id })).map((e) => ({
    icon: e.icon,
    title: e.title,
    text: [e.by ?? 'Sistem', e.text].filter(Boolean).join(' · '),
    time: new Date(e.at).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' }),
  }))


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [rows, [canCreate]] = await Promise.all([
    ctx.queries.ask(ListDepreciationRuns, {}),
    can(ctx),
  ])
  return respond.view('assets::depreciation-runs/index', {
    canCreate,
    ...gridPage(
      ctx.query,
      rows.map((d) => ({
        id: d.id,
        cells: [d.number, d.period, money(d.total), statusLabel(d.status)],
        tone: stateTone(DepreciationRunMachine, d.status),
      })),
      [
        { value: 'number', label: 'Çalıştırma no', text: (r) => r.cells[0]! },
        { value: 'period', label: 'Dönem (YYYY-AA)', text: (r) => r.cells[1]! },
      ]
    ),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

const sumText = (amounts: readonly string[]) =>
  amounts.reduce((sum, a) => sum.add(Money.parse(a, 'TRY')), Money.zero('TRY')).toDecimalString()

interface Values {
  period: string
  notes: string
}

async function form(
  ctx: HttpRequestContext,
  record: DepreciationRunDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const open = !record || record.status === DepreciationRunMachine.initial
  const lines = record ? await ctx.queries.ask(GetDepreciationRunLines, { id: record.id }) : []
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  return respond.view(
    'assets::depreciation-runs/form',
    {
      record: record ?? null,
      title: record ? record.period : 'Yeni amortisman çalıştırması',
      number: record ? record.number : '',
      values,
      total: money(sumText(lines.map((l) => l.amount))),
      lines: lines.map((l) => ({ ...l, amount: money(l.amount), href: ctx.url('assets.show', { id: l.assetId }) })),
      editable: record ? canUpdate && open : canCreate,
      deletable: !!record && canDelete && open,
      ...flow,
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

const valuesOf = (d: DepreciationRunDto): Values => ({
  period: d.period,
  notes: d.notes,
})

const read = (ctx: HttpRequestContext): Values => ({
  period: str(ctx.body.period),
  notes: str(ctx.body.notes),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    period: v.period,
    notes: v.notes,
  }) as DepreciationRunInput

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, { period: localDate(new Date()).slice(0, 7) }, {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateDepreciationRun, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetDepreciationRun, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: 'Kaydedildi.' } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetDepreciationRun, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateDepreciationRun, {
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
  const record = await ctx.queries.ask(GetDepreciationRun, { id: ctx.params.id! })
  return respond.view('assets::depreciation-runs/delete', {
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
    const record = await ctx.queries.ask(GetDepreciationRun, { id: ctx.params.id! })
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
    await ctx.commands.dispatch(DeleteDepreciationRun, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetDepreciationRun, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
