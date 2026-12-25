/** İnsan kaynakları · İzin talepleri: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError } from '@atlas/kernel'
import { gridPage, localDate, processSteps, respond, stateTone, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateLeaveRequest,
  DeleteLeaveRequest,
  GetLeaveRequest,
  ListLeaveRequests,
  UpdateLeaveRequest,
  GetEmployeeByUser,
  GetLeaveRequestCheck,
  ShortenLeaveRequest,
  SubmitLeaveRequest,
  ApproveLeaveRequest,
  RejectLeaveRequest,
  CancelLeaveRequest,
  LeaveRequestMachine,
  ListEmployees,
  ListLeaveTypes,
  GetLeaveRequestCustomFields,
  GetLeaveRequestTimeline,
  type LeaveRequestDto,
  type LeaveRequestInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'leave-requests'
const DECISIONS = ['approve', 'reject']
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('hr.leave-request.create'), ctx.can('hr.leave-request.update'), ctx.can('hr.leave-request.delete')])
const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')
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
  !value || options.some((o) => o.value === value) ? options : [...options, { value, label: 'Listede olmayan kayıt' }]

const employeeOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListEmployees, {})).map((d) => ({ value: d.id, label: [d.number, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const leaveTypeOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListLeaveTypes, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const statusLabel = (id: string) => LeaveRequestMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS = {
  'submit': SubmitLeaveRequest,
  'approve': ApproveLeaveRequest,
  'reject': RejectLeaveRequest,
  'cancel': CancelLeaveRequest,
} as const
type TransitionId = keyof typeof TRANSITIONS

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: LeaveRequestDto) {
  const allowed = await Promise.all(LeaveRequestMachine.transitions.map((t) => ctx.can(`hr.leave-request.${t.id}`)))
  return {
    steps: processSteps(LeaveRequestMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(LeaveRequestMachine, record.status) },
    actions: LeaveRequestMachine.transitions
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

/** Onay bandı: bekleyen talebin bağlantısı ya da son reddin nedeni. */
const approvalState = (d: LeaveRequestDto) =>
  d.approvalRequestId
    ? { variant: 'info', text: 'Kayıt onay bekliyor.', href: `/base/approvals/${d.approvalRequestId}` }
    : d.approvalNote
      ? { variant: 'warning', text: d.approvalNote, href: '' }
      : null

/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canReport, canExport] = await Promise.all([ctx.can('hr.leave-request.report'), ctx.can('hr.leave-request.export')])
  return [
    ...(canReport ? [{ text: 'İzin kullanımı', icon: 'ti ti-chart-bar', href: ctx.url(`${PREFIX}.report-usage`) }] : []),
    ...(canExport
      ? [{ text: 'Dışa aktar', icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}

/** Listenin öbür görünümleri ve "yalnızca benimkiler" süzgeci */
export function leaveRequestViews(ctx: HttpRequestContext, current: 'index' | 'board' | 'calendar') {
  const mine = ctx.query.mine === '1'
  const href = (name: string, own: boolean) => `${ctx.url(`${PREFIX}.${name}`)}${own ? '?mine=1' : ''}`
  const views = [
    { name: 'index', text: 'Liste', icon: 'ti ti-list' },
    { name: 'calendar', text: 'İzin takvimi', icon: 'ti ti-calendar' },
  ]
  return [
    ...views.filter((v) => v.name !== current).map((v) => ({ text: v.text, icon: v.icon, href: href(v.name, mine) })),
    { text: mine ? 'Tümünü göster' : 'Onayı bende olanlar', icon: mine ? 'ti ti-users' : 'ti ti-user', href: href(current, !mine) },
  ]
}
/** Süzgeç açıksa yalnızca oturumdaki kullanıcının kayıtları */
export const leaveRequestMine = <T extends { readonly approverUserId: string | null }>(ctx: HttpRequestContext, rows: T[]): T[] =>
  ctx.query.mine === '1' ? rows.filter((d) => d.approverUserId === ctx.userId) : rows

/**
 * Formdan gelen `custom[kod]` değerleri: çoklu seçim liste, diğerleri tek değer (evet/hayırda gizli "false"
 * ile işaretli kutunun son değeri). Şirketin tanımı yoksa gönderilmez.
 */
async function customInput(ctx: HttpRequestContext): Promise<Record<string, unknown> | undefined> {
  const { definitions } = await ctx.queries.ask(GetLeaveRequestCustomFields, {})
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
  const { definitions, values } = await ctx.queries.ask(GetLeaveRequestCustomFields, id ? { id } : {})
  const errors = Object.fromEntries(Object.entries(failure?.fields ?? {}).flatMap(([path, message]) => (path.startsWith('custom.') ? [[path.slice(7), message]] : [])))
  return { definitions, values: given ?? values, errors }
}

/** Kaydın geçmişi, ekrandaki biçimiyle */
const timelineOf = async (ctx: HttpRequestContext, id: string) =>
  (await ctx.queries.ask(GetLeaveRequestTimeline, { id })).map((e) => ({
    icon: e.icon,
    title: e.title,
    text: [e.by ?? 'Sistem', e.text].filter(Boolean).join(' · '),
    time: new Date(e.at).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' }),
  }))


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [all, [canCreate], reports, employeeChoices, leaveTypeChoices] = await Promise.all([
    ctx.queries.ask(ListLeaveRequests, {}),
    can(ctx),
    outputs(ctx),
    employeeOptions(ctx),
    leaveTypeOptions(ctx),
  ])
  const rows = leaveRequestMine(ctx, all)
  return respond.view('hr::leave-requests/index', {
    canCreate,
    views: leaveRequestViews(ctx, 'index'),
    reports,
    ...gridPage(
      ctx.query,
      rows.map((d) => ({
        id: d.id,
        cells: [d.number, optionLabel(employeeChoices, d.employeeId), optionLabel(leaveTypeChoices, d.typeId), dmy(d.startDate), dmy(d.endDate), d.days ?? '', statusLabel(d.status)],
        tone: stateTone(LeaveRequestMachine, d.status),
      })),
      [
        { value: 'number', label: 'Talep no', text: (r) => r.cells[0]! },
        { value: 'employeeId', label: 'Personel', text: (r) => r.cells[1]! },
        { value: 'typeId', label: 'İzin türü', text: (r) => r.cells[2]! },
      ]
    ),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  employeeId: string
  typeId: string
  startDate: string
  endDate: string
  halfDay: string
  days?: string
  documentNo: string
  reason: string
  approverUserId?: string
  rejectReason?: string
  custom?: Record<string, unknown> | undefined
}

async function form(
  ctx: HttpRequestContext,
  record: LeaveRequestDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [employeeChoices, leaveTypeChoices] = await Promise.all([employeeOptions(ctx), leaveTypeOptions(ctx)])
  const open = !record || record.status === LeaveRequestMachine.initial
  const check = record ? await ctx.queries.ask(GetLeaveRequestCheck, { id: record.id }) : null
  const steps = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  // İzni olsa da sonuçlandıramayacak kişiye (kendi talebi, başka ekip) onay düğmeleri kapalı gelir.
  const flow = { ...steps, actions: steps.actions.map((a) => (DECISIONS.includes(a.id) && !check?.canDecide ? { ...a, disabled: true } : a)) }
  return respond.view(
    'hr::leave-requests/form',
    {
      record: record ?? null,
      title: check ? check.employeeName : 'Yeni izin talebi',
      number: record ? record.number : '',
      values,
      options: {
        employeeId: withCurrent(employeeChoices, values.employeeId),
        typeId: withCurrent(leaveTypeChoices, values.typeId),
      },
      editable: record ? canUpdate && open : canCreate,
      deletable: !!record && canDelete && open,
      check,
      canReject: flow.actions.some((a) => a.id === 'reject' && !a.disabled),
      canShorten: !!check?.canDecide && record?.status === 'approved' && record.startDate !== record.endDate && (await ctx.can('hr.leave-request.cancel')),
      ...flow,
      approval: record ? approvalState(record) : null,
      customFields: await customSection(ctx, record?.id, values.custom, extra.failure),
      timeline: record ? await timelineOf(ctx, record.id) : [],
      ...extra,
      links: {
        index: ctx.url(`${PREFIX}.index`),
        action: record ? ctx.url(`${PREFIX}.update`, { id: record.id }) : ctx.url(`${PREFIX}.store`),
        remove: record ? ctx.url(`${PREFIX}.delete`, { id: record.id }) : '',
        shorten: record ? ctx.url(`${PREFIX}.shorten`, { id: record.id }) : '',
        act: (t: string) => (record ? ctx.url(`${PREFIX}.${t}`, { id: record.id }) : ''),
      },
    },
    status
  )
}

const valuesOf = (d: LeaveRequestDto): Values => ({
  employeeId: d.employeeId ?? '',
  typeId: d.typeId ?? '',
  startDate: d.startDate ?? '',
  endDate: d.endDate ?? '',
  halfDay: d.halfDay ? 'true' : '',
  days: d.days ?? '',
  documentNo: d.documentNo,
  reason: d.reason,
  approverUserId: d.approverUserId ?? '',
  rejectReason: d.rejectReason,
})

const read = (ctx: HttpRequestContext): Values => ({
  employeeId: str(ctx.body.employeeId),
  typeId: str(ctx.body.typeId),
  startDate: str(ctx.body.startDate),
  endDate: str(ctx.body.endDate),
  halfDay: flag(ctx.body.halfDay) ? 'true' : '',
  documentNo: str(ctx.body.documentNo),
  reason: str(ctx.body.reason),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.employeeId ? { employeeId: v.employeeId } : {}),
    ...(v.typeId ? { typeId: v.typeId } : {}),
    ...(v.startDate ? { startDate: v.startDate } : {}),
    ...(v.endDate ? { endDate: v.endDate } : {}),
    halfDay: v.halfDay === 'true',
    documentNo: v.documentNo,
    reason: v.reason,
    ...(v.custom ? { custom: v.custom } : {}),
  }) as LeaveRequestInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  startDate: localDate(new Date()),
  endDate: localDate(new Date()),
})

/** Personel kartından gelen kişi, yoksa oturumdaki kullanıcının kendi kaydı seçili gelir. */
export async function create(ctx: HttpRequestContext): Promise<HttpResponse> {
  const own = ctx.query.employeeId || !ctx.userId || !(await ctx.can('hr.employee.read')) ? null : await ctx.queries.ask(GetEmployeeByUser, { userId: ctx.userId })
  return form(ctx, undefined, { ...defaults(), employeeId: str(ctx.query.employeeId) || (own?.id ?? '') }, {})
}

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    const record = await ctx.commands.dispatch(CreateLeaveRequest, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetLeaveRequest, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: 'Kaydedildi.' } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetLeaveRequest, { id: ctx.params.id! })
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    await ctx.commands.dispatch(UpdateLeaveRequest, {
      ...inputOf(v),
      id: record.id,
      version: Number(ctx.body.version) || record.version,
    })
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, record, { ...valuesOf(record), ...v }, { failure: formFailure(error) }, 422)
  }
}

export async function confirmDelete(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetLeaveRequest, { id: ctx.params.id! })
  return respond.view('hr::leave-requests/delete', {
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
    const record = await ctx.queries.ask(GetLeaveRequest, { id: ctx.params.id! })
    try {
      await ctx.commands.dispatch(TRANSITIONS[transition], {
        id: record.id,
        version: Number(ctx.body.version) || record.version,
        ...(transition === 'reject' ? { rejectReason: str(ctx.body.rejectReason) } : {}),
      } as never)
      return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
    } catch (error) {
      return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
    }
  }
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteLeaveRequest, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetLeaveRequest, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}

/** Erken dönüş: onaylı iznin bitişi öne alınır. */
export async function shorten(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetLeaveRequest, { id: ctx.params.id! })
  try {
    await ctx.commands.dispatch(ShortenLeaveRequest, { id: record.id, version: Number(ctx.body.version) || record.version, endDate: str(ctx.body.endDate) })
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
