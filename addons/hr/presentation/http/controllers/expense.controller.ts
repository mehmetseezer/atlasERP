/** İnsan kaynakları · Masraf talepleri: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, numberLocale } from '@atlas/kernel'
import { pageGrid, pageRequest, processSteps, respond, stateTone, type CommandDefinition, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateExpense,
  DeleteExpense,
  GetEmployeeByUser,
  GetExpense,
  GetExpenseCheck,
  PageExpenses,
  UpdateExpense,
  SubmitExpense,
  ApproveExpense,
  RejectExpense,
  PayExpense,
  CancelExpense,
  ExpenseMachine,
  ListEmployees,
  ListExpenseLinkChoices,
  GetExpenseCustomFields,
  type ExpenseDetailDto,
  type ExpenseDocumentInput,
} from '../../../contracts/index.ts'
import { lineInputs, lineScreen, lineValues, readLines, type LineValues } from './expense-line.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'expenses'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('hr.expense.create'), ctx.can('hr.expense.update'), ctx.can('hr.expense.delete')])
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

const employeeOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListEmployees, {})).map((d) => ({ value: d.id, label: [d.number, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListExpenseLinkChoices, { source: 'baseUser' }))
const statusLabel = (id: string) => ExpenseMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS: Readonly<Record<(typeof ExpenseMachine.transitions)[number]['id'], CommandDefinition<{ readonly id: string; readonly version: number }, ExpenseDetailDto>>> = {
  'submit': SubmitExpense,
  'approve': ApproveExpense,
  'reject': RejectExpense,
  'pay': PayExpense,
  'cancel': CancelExpense,
}
type TransitionId = keyof typeof TRANSITIONS
const DECISIONS: readonly string[] = ['approve', 'reject', 'pay']
/** Düğmenin iletişim kutusunda sorduğu alanlar */
const ASKS: Readonly<Partial<Record<TransitionId, readonly string[]>>> = {
  'reject': ['rejectReason'],
}
/** Kutunun açılıştaki değerleri kaydın bugünkü değerleridir. */
const askValues = (d: ExpenseDetailDto): Record<string, string> => ({
  rejectReason: d.rejectReason,
})

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: ExpenseDetailDto) {
  const allowed = await Promise.all(ExpenseMachine.transitions.map((t) => ctx.can(`hr.expense.${t.id}`)))
  return {
    steps: processSteps(ExpenseMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(ExpenseMachine, record.status) },
    actions: ExpenseMachine.transitions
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
const approvalState = (d: ExpenseDetailDto) =>
  d.approvalRequestId
    ? { variant: 'info', text: __('Kayıt onay bekliyor.'), href: `/base/approvals/${d.approvalRequestId}` }
    : d.approvalNote
      ? { variant: 'warning', text: d.approvalNote, href: '' }
      : null

/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canReport, canExport] = await Promise.all([ctx.can('hr.expense.report'), ctx.can('hr.expense.export')])
  return [
    ...(canReport ? [{ text: __('Masraf raporu'), icon: 'ti ti-chart-bar', href: ctx.url(`${PREFIX}.report-summary`) }] : []),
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
  const { definitions } = await ctx.queries.ask(GetExpenseCustomFields, {})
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
  const { definitions, values } = await ctx.queries.ask(GetExpenseCustomFields, id ? { id } : {})
  const errors = Object.fromEntries(Object.entries(failure?.fields ?? {}).flatMap(([path, message]) => (path.startsWith('custom.') ? [[path.slice(7), message]] : [])))
  return { definitions, values: given ?? values, errors }
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, employeeChoices, baseUserChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    employeeOptions(ctx),
    baseUserOptions(ctx),
  ])
  const fields = [
    { value: 'number', label: __('Talep no') },
    { value: 'employeeId', label: __('Personel'), options: employeeChoices },
    { value: 'subject', label: __('Konu') },
    { value: 'approverUserId', label: __('Onaylayan'), options: baseUserChoices },
    { value: 'rejectReason', label: __('Ret nedeni') },
    { value: 'paymentNo', label: __('Ödeme fişi') },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageExpenses, { grid })
  return respond.view('hr::expenses/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.number, optionLabel(employeeChoices, d.employeeId), d.subject, optionLabel(baseUserChoices, d.approverUserId), d.rejectReason, d.paymentNo, money(d.taxAmountTotal), money(d.amountTotal), statusLabel(d.status)],
      tone: stateTone(ExpenseMachine, d.status),
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  employeeId: string
  subject: string
  notes: string
  lines: LineValues[]
  custom?: Record<string, unknown> | undefined
}

async function form(
  ctx: HttpRequestContext,
  record: ExpenseDetailDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string; asking?: { id: TransitionId; values: Record<string, string> } },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [employeeChoices, baseUserChoices] = await Promise.all([employeeOptions(ctx), baseUserOptions(ctx)])
  const open = !record || (ExpenseMachine.editable as readonly string[]).includes(record.status)
  const check = record ? await ctx.queries.ask(GetExpenseCheck, { id: record.id }) : null
  const steps = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  // İzni olsa da sonuçlandıramayacak kişiye (kendi masrafı, başka ekip) düğmeler kapalı; ödemeyi finans yapıyorsa "Ödendi" yoktur.
  const flow = {
    ...steps,
    actions: steps.actions
      .filter((a) => a.id !== 'pay' || !check?.financePays)
      .map((a) => ((DECISIONS.includes(a.id) || (a.id === 'cancel' && record?.status === 'approved')) && !check?.canDecide ? { ...a, disabled: true, title: __('Personelin yöneticisi ya da insan kaynakları yapar') } : a)),
  }
  const editable = record ? canUpdate && open : canCreate
  return respond.view(
    'hr::expenses/form',
    {
      record: record ?? null,
      title: record ? record.subject : __('Yeni masraf talebi'),
      number: record ? record.number : '',
      values,
      options: {
        employeeId: withCurrent(employeeChoices, values.employeeId),
      },
      editable,
      lines: await lineScreen(ctx, values.lines ?? [], record?.lines ?? [], editable),
      totals: record ? { rows: [{ label: __('KDV toplamı'), value: money(record.taxAmountTotal) }], grand: { label: __('Toplam'), value: money(record.amountTotal) } } : null,
      system: record ? { approverUserId: optionLabel(baseUserChoices, record.approverUserId), rejectReason: record.rejectReason, paymentNo: record.paymentNo } : {},
      asking: null,
      askValues: record ? askValues(record) : {},
      deletable: !!record && canDelete && record.status === ExpenseMachine.initial,
      ...flow,
      warnings: check?.warnings ?? [],
      approval: record ? approvalState(record) : null,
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

const valuesOf = (d: ExpenseDetailDto): Values => ({
  employeeId: d.employeeId ?? '',
  subject: d.subject,
  notes: d.notes,
  lines: lineValues(d.lines),
})

const read = (ctx: HttpRequestContext): Values => ({
  employeeId: str(ctx.body.employeeId),
  subject: str(ctx.body.subject),
  notes: str(ctx.body.notes),
  lines: readLines(ctx),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.employeeId ? { employeeId: v.employeeId } : {}),
    subject: v.subject,
    notes: v.notes,
    lines: lineInputs(v.lines),
    ...(v.custom ? { custom: v.custom } : {}),
  }) as ExpenseDocumentInput

/** Masrafı çoğunlukla harcayan girer: personel, oturumdaki kullanıcının kaydıyla gelir. */
const ownEmployee = async (ctx: HttpRequestContext) =>
  ctx.userId && (await ctx.can('hr.employee.read')) ? ((await ctx.queries.ask(GetEmployeeByUser, { userId: ctx.userId }))?.id ?? '') : ''

export const create = async (ctx: HttpRequestContext) => form(ctx, undefined, { employeeId: str(ctx.query.employeeId) || (await ownEmployee(ctx)) }, {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    const record = await ctx.commands.dispatch(CreateExpense, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetExpense, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetExpense, { id: ctx.params.id! })
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    await ctx.commands.dispatch(UpdateExpense, {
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
  const record = await ctx.queries.ask(GetExpense, { id: ctx.params.id! })
  return respond.view('hr::expenses/delete', {
    record,
    title: record.subject,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

/** Süreç düğmesi: durum geçişi komutunu çalıştırır; hata kayıt sayfasında gösterilir. */
export function act(transition: TransitionId) {
  return async (ctx: HttpRequestContext): Promise<HttpResponse> => {
    const record = await ctx.queries.ask(GetExpense, { id: ctx.params.id! })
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
    await ctx.commands.dispatch(DeleteExpense, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetExpense, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
