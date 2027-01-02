/** Bordro · Bordro dönemleri: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { __, translated, dateText, numberLocale } from '@atlas/kernel'
import { pageGrid, pageRequest, processSteps, respond, stateTone, type CommandDefinition, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreatePeriod,
  DeletePeriod,
  GetPeriod,
  PagePeriods,
  UpdatePeriod,
  CalculatePeriod,
  ReopenPeriod,
  ApprovePeriod,
  PostPeriod,
  ReversePeriod,
  PeriodMachine,
  GetPeriodJourney,
  PayrollPeriodPanel,
  type PeriodDto,
  type PeriodInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import { periodDetail } from './slips.controller.ts'

const PREFIX = 'periods'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('payroll.period.create'), ctx.can('payroll.period.update'), ctx.can('payroll.period.delete')])
const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
const money = (v: string | null) =>
  v === null ? '' : Number(v).toLocaleString(numberLocale(), { minimumFractionDigits: 2, maximumFractionDigits: 4 })
const statusLabel = (id: string) => PeriodMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS: Readonly<Record<(typeof PeriodMachine.transitions)[number]['id'], CommandDefinition<{ readonly id: string; readonly version: number }, PeriodDto>>> = {
  'calculate': CalculatePeriod,
  'reopen': ReopenPeriod,
  'approve': ApprovePeriod,
  'post': PostPeriod,
  'reverse': ReversePeriod,
}
type TransitionId = keyof typeof TRANSITIONS
/** Düğmenin iletişim kutusunda sorduğu alanlar */
const ASKS: Readonly<Partial<Record<TransitionId, readonly string[]>>> = {
  'reverse': ['reverseReason'],
}
/** Kutunun açılıştaki değerleri kaydın bugünkü değerleridir. */
const askValues = (d: PeriodDto): Record<string, string> => ({
  reverseReason: d.reverseReason,
})

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: PeriodDto) {
  const allowed = await Promise.all(PeriodMachine.transitions.map((t) => ctx.can(`payroll.period.${t.id}`)))
  return {
    steps: processSteps(PeriodMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(PeriodMachine, record.status) },
    actions: PeriodMachine.transitions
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

/** Onay bandı: bekleyen talebin bağlantısı ya da son reddin nedeni. */
const approvalState = (d: PeriodDto) =>
  d.approvalRequestId
    ? { variant: 'info', text: __('Kayıt onay bekliyor.'), href: `/base/approvals/${d.approvalRequestId}` }
    : d.approvalNote
      ? { variant: 'warning', text: d.approvalNote, href: '' }
      : null


/** Hızlı süzgecin alanları */
const FIELDS = translated([
  { value: 'number', label: 'Bordro no' },
  { value: 'month', label: 'Dönem (YYYY-AA)' },
])

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate]] = await Promise.all([
    can(ctx),
  ])
  const grid = pageRequest(ctx.query, FIELDS)
  const page = await ctx.queries.ask(PagePeriods, { grid })
  return respond.view('payroll::periods/index', {
    canCreate,
    ...pageGrid(grid, page, FIELDS, (d) => ({
      id: d.id,
      cells: [d.number, d.month, dmy(d.paymentDate), d.employeeCount === null ? '' : String(d.employeeCount), money(d.grossTotal), money(d.netTotal), statusLabel(d.status)],
      tone: stateTone(PeriodMachine, d.status),
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  month: string
  paymentDate: string
  notes: string
}

async function form(
  ctx: HttpRequestContext,
  record: PeriodDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string; asking?: { id: TransitionId; values: Record<string, string> } },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const open = !record || record.status === PeriodMachine.initial
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  return respond.view(
    'payroll::periods/form',
    {
      record: record ?? null,
      title: record ? record.month : __('Yeni bordro dönemi'),
      number: record ? record.number : '',
      values,
      editable: record ? canUpdate && open : canCreate,
      system: record ? { employeeCount: record.employeeCount === null ? '' : String(record.employeeCount), grossTotal: money(record.grossTotal), netTotal: money(record.netTotal), costTotal: money(record.costTotal), postedOn: dmy(record.postedOn), reverseReason: record.reverseReason } : {},
      asking: null,
      askValues: record ? askValues(record) : {},
      deletable: !!record && canDelete && open,
      ...flow,
      approval: record ? approvalState(record) : null,
      detail: record ? await periodDetail(ctx, record) : null,
      journey: record ? await ctx.queries.ask(GetPeriodJourney, { periodId: record.id }) : [],
      panels: record ? await ctx.panels(PayrollPeriodPanel, { periodId: record.id, status: record.status }) : [],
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

const valuesOf = (d: PeriodDto): Values => ({
  month: d.month,
  paymentDate: d.paymentDate ?? '',
  notes: d.notes,
})

const read = (ctx: HttpRequestContext): Values => ({
  month: str(ctx.body.month),
  paymentDate: str(ctx.body.paymentDate),
  notes: str(ctx.body.notes),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    month: v.month,
    ...(v.paymentDate ? { paymentDate: v.paymentDate } : {}),
    notes: v.notes,
  }) as PeriodInput

/** Çalışma alanı açılacak ayı adreste verir. */
export const create = (ctx: HttpRequestContext) => form(ctx, undefined, { month: str(ctx.query.month).slice(0, 7) }, {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreatePeriod, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

/** Kayıttan ya da puantaj yenilemeden sonra gösterilen sonuç */
function notice(ctx: HttpRequestContext): { failure?: FormFailure; saved?: string } {
  if (ctx.query.saved === '1') return { saved: __('Kaydedildi.') }
  if (ctx.query.failed) return { failure: { message: str(ctx.query.failed).slice(0, 500), fields: {} } }
  if (ctx.query.filled === undefined) return {}
  const kept = Number(ctx.query.kept) || 0
  return { saved: __('{filled} puantaj güncellendi.{kept}', { filled: Number(ctx.query.filled) || 0, kept: kept ? __(' Elle düzeltilmiş {kept} puantaj değiştirilmedi.', { kept }) : '' }) }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetPeriod, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), notice(ctx))
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetPeriod, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdatePeriod, {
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
  const record = await ctx.queries.ask(GetPeriod, { id: ctx.params.id! })
  return respond.view('payroll::periods/delete', {
    record,
    title: record.month,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

/** Süreç düğmesi: durum geçişi komutunu çalıştırır; hata kayıt sayfasında gösterilir. */
export function act(transition: TransitionId) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const record = await ctx.queries.ask(GetPeriod, { id: ctx.params.id! })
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
    await ctx.commands.dispatch(DeletePeriod, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetPeriod, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
