/** Bordro · Kıdem ve ihbar hesabı: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, dateText, decimalText, numberLocale } from '@atlas/kernel'
import { localDate, pageGrid, pageRequest, processSteps, respond, stateTone, type CommandDefinition, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateTermination,
  DeleteTermination,
  GetTermination,
  GetTerminationRelease,
  PageTerminations,
  UpdateTermination,
  ApproveTermination,
  ReverseTermination,
  TerminationPanel,
  TerminationMachine,
  ListTerminationLinkChoices,
  type TerminationDto,
  type TerminationInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'terminations'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('payroll.termination.create'), ctx.can('payroll.termination.update'), ctx.can('payroll.termination.delete')])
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

const hrEmployeeOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListTerminationLinkChoices, { source: 'hrEmployee' }))
const statusLabel = (id: string) => TerminationMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS: Readonly<Record<(typeof TerminationMachine.transitions)[number]['id'], CommandDefinition<{ readonly id: string; readonly version: number }, TerminationDto>>> = {
  'approve': ApproveTermination,
  'reverse': ReverseTermination,
}
type TransitionId = keyof typeof TRANSITIONS
/** Düğmenin iletişim kutusunda sorduğu alanlar */
const ASKS: Readonly<Partial<Record<TransitionId, readonly string[]>>> = {
  'reverse': ['reverseReason'],
}

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: TerminationDto) {
  const allowed = await Promise.all(TerminationMachine.transitions.map((t) => ctx.can(`payroll.termination.${t.id}`)))
  return {
    steps: processSteps(TerminationMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(TerminationMachine, record.status) },
    actions: TerminationMachine.transitions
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


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], hrEmployeeChoices] = await Promise.all([
    can(ctx),
    hrEmployeeOptions(ctx),
  ])
  const fields = [
    { value: 'number', label: __('Hesap no') },
    { value: 'employeeId', label: __('Personel'), options: hrEmployeeChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageTerminations, { grid })
  return respond.view('payroll::terminations/index', {
    canCreate,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.number, optionLabel(hrEmployeeChoices, d.employeeId), dmy(d.hiredOn), dmy(d.lastDay), money(d.monthlyWage), money(d.benefits), statusLabel(d.status)],
      tone: stateTone(TerminationMachine, d.status),
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  employeeId: string
  hiredOn: string
  lastDay: string
  monthlyWage: string
  benefits: string
  severanceDue: string
  noticeDue: string
  unusedLeaveDays: string
  notes: string
}

async function form(
  ctx: HttpRequestContext,
  record: TerminationDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string; asking?: { id: TransitionId; values: Record<string, string> } },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [hrEmployeeChoices] = await Promise.all([hrEmployeeOptions(ctx)])
  const open = !record || record.status === TerminationMachine.initial
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  return respond.view(
    'payroll::terminations/form',
    {
      record: record ?? null,
      title: record ? record.number : __('Yeni çıkış hesabı'),
      number: record ? record.number : '',
      values,
      options: {
        employeeId: withCurrent(hrEmployeeChoices, values.employeeId),
      },
      editable: record ? canUpdate && open : canCreate,
      system: record ? { seniorityDays: record.seniorityDays === null ? '' : String(record.seniorityDays), noticeWeeks: record.noticeWeeks === null ? '' : String(record.noticeWeeks), severance: money(record.severance), noticePay: money(record.noticePay), leavePay: money(record.leavePay), sgkTotal: money(record.sgkTotal), sgkBase: money(record.sgkBase), sgkEmployer: money(record.sgkEmployer), taxBase: money(record.taxBase), incomeTax: money(record.incomeTax), stampTax: money(record.stampTax), net: money(record.net), reverseReason: record.reverseReason } : {},
      asking: null,
      panels: record ? await ctx.panels(TerminationPanel, { terminationId: record.id, status: record.status }) : [],
      deletable: !!record && canDelete && open,
      ...flow,
      ...extra,
      links: {
        index: ctx.url(`${PREFIX}.index`),
        action: record ? ctx.url(`${PREFIX}.update`, { id: record.id }) : ctx.url(`${PREFIX}.store`),
        remove: record ? ctx.url(`${PREFIX}.delete`, { id: record.id }) : '',
        release: record ? ctx.url(`${PREFIX}.release`, { id: record.id }) : '',
        act: (t: string) => (record ? ctx.url(`${PREFIX}.${t}`, { id: record.id }) : ''),
      },
    },
    status
  )
}

const valuesOf = (d: TerminationDto): Values => ({
  employeeId: d.employeeId ?? '',
  hiredOn: d.hiredOn ?? '',
  lastDay: d.lastDay ?? '',
  monthlyWage: d.monthlyWage ?? '',
  benefits: d.benefits ?? '',
  severanceDue: d.severanceDue ? 'true' : '',
  noticeDue: d.noticeDue ? 'true' : '',
  unusedLeaveDays: d.unusedLeaveDays ?? '',
  notes: d.notes,
})

const read = (ctx: HttpRequestContext): Values => ({
  employeeId: str(ctx.body.employeeId),
  hiredOn: str(ctx.body.hiredOn),
  lastDay: str(ctx.body.lastDay),
  monthlyWage: str(ctx.body.monthlyWage),
  benefits: str(ctx.body.benefits),
  severanceDue: flag(ctx.body.severanceDue) ? 'true' : '',
  noticeDue: flag(ctx.body.noticeDue) ? 'true' : '',
  unusedLeaveDays: str(ctx.body.unusedLeaveDays),
  notes: str(ctx.body.notes),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.employeeId ? { employeeId: v.employeeId } : {}),
    ...(v.hiredOn ? { hiredOn: v.hiredOn } : {}),
    ...(v.lastDay ? { lastDay: v.lastDay } : {}),
    ...(v.monthlyWage ? { monthlyWage: v.monthlyWage } : {}),
    ...(v.benefits ? { benefits: v.benefits } : {}),
    severanceDue: v.severanceDue === 'true',
    noticeDue: v.noticeDue === 'true',
    ...(v.unusedLeaveDays ? { unusedLeaveDays: v.unusedLeaveDays } : {}),
    notes: v.notes,
  }) as TerminationInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  severanceDue: '',
  noticeDue: '',
  unusedLeaveDays: '0',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateTermination, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetTermination, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetTermination, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateTermination, {
      ...inputOf(v),
      id: record.id,
      version: Number(ctx.body.version) || record.version,
    })
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, record, v, { failure: formFailure(error) }, 422)
  }
}

/** İbraname, A4 çıktı (ADR-0083) */
export async function release(ctx: HttpRequestContext): Promise<HttpResponse> {
  const d = await ctx.queries.ask(GetTerminationRelease, { id: ctx.params.id! })
  const row = (label: string, value: string) => (Number(value) ? [{ label, value: money(value) }] : [])
  return respond.view('payroll::terminations/release', {
    company: d.company,
    warning: !d.isApproved ? __('Çıkış hesabı kesinleşmedi; tutarlar değişebilir.') : localDate(new Date()) < d.releaseFrom ? __('Bu ibraname {date} tarihinden önce imzalanırsa geçersizdir.', { date: dateText(d.releaseFrom) }) : '',
    person: [{ label: __('Personel'), value: d.employeeName }, { label: __('İşe giriş'), value: dateText(d.hiredOn) }, { label: __('Son çalışma günü'), value: dateText(d.lastDay) }],
    document: [{ label: __('Hesap no'), value: d.number }, { label: __('En erken imza tarihi'), value: dateText(d.releaseFrom) }],
    earnings: [...row(__('Kıdem tazminatı'), d.severance), ...row(__('İhbar tazminatı'), d.noticePay), ...row(__('Kullanılmayan yıllık izin ücreti ({days} gün)', { days: decimalText(d.unusedLeaveDays) }), d.leavePay)],
    deductions: [...row(__('SGK ve işsizlik primi, işçi payı'), d.sgk), ...row(__('Gelir vergisi'), d.incomeTax), ...row(__('Damga vergisi'), d.stampTax)],
    net: money(d.net),
    text: __('{company} işyerindeki iş sözleşmem {lastDay} tarihinde sona ermiştir. Yukarıda türü ve tutarı yazılı alacaklarımın net {net} TL karşılığını banka hesabıma eksiksiz aldım. İşvereni yalnızca bu alacaklar yönünden ibra ederim.', { company: d.company.name, lastDay: dateText(d.lastDay), net: money(d.net) }),
    name: d.employeeName,
    back: ctx.url(`${PREFIX}.show`, { id: ctx.params.id! }),
  })
}

export async function confirmDelete(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetTermination, { id: ctx.params.id! })
  return respond.view('payroll::terminations/delete', {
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
    const record = await ctx.queries.ask(GetTermination, { id: ctx.params.id! })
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
    await ctx.commands.dispatch(DeleteTermination, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetTermination, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
