/** İnsan kaynakları · İstihdam dönemleri: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __, dateText } from '@atlas/kernel'
import { localDate, processSteps, respond, stateTone, pageGrid, pageRequest, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateEmployment,
  DeleteEmployment,
  GetEmployment,
  GetEmploymentWarnings,
  GetEmploymentJourney,
  UpdateEmployment,
  StartEmployment,
  TerminateEmployment,
  EmploymentMachine,
  EmploymentContractTypeOptions,
  EmploymentWorkTypeOptions,
  ListEmployees,
  ListDepartments,
  ListPositions,
  ListTerminationCodes,
  GetEmploymentCustomFields,
  PageEmployments,
  type EmploymentDto,
  type EmploymentInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'employments'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('hr.employment.create'), ctx.can('hr.employment.update'), ctx.can('hr.employment.delete')])
const dmy = (iso: string | null) => (iso ? dateText(iso) : '')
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
const departmentOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListDepartments, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const positionOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListPositions, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const terminationCodeOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListTerminationCodes, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const statusLabel = (id: string) => EmploymentMachine.states.find((st) => st.id === id)?.label ?? id
const TRANSITIONS = {
  'start': StartEmployment,
  'terminate': TerminateEmployment,
} as const
type TransitionId = keyof typeof TRANSITIONS

/** Süreç adımları, durum rozeti ve "Süreç" düğmeleri durum makinesinden üretilir. */
async function process(ctx: HttpRequestContext, record: EmploymentDto) {
  const allowed = await Promise.all(EmploymentMachine.transitions.map((t) => ctx.can(`hr.employment.${t.id}`)))
  return {
    steps: processSteps(EmploymentMachine, record.status),
    badge: { text: statusLabel(record.status), variant: stateTone(EmploymentMachine, record.status) },
    actions: EmploymentMachine.transitions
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
  const [canReport, canExport] = await Promise.all([ctx.can('hr.employment.report'), ctx.can('hr.employment.export')])
  return [
    ...(canReport ? [{ text: __('Giriş ve çıkış raporu'), icon: 'ti ti-chart-bar', href: ctx.url(`${PREFIX}.report-turnover`) }] : []),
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
  const { definitions } = await ctx.queries.ask(GetEmploymentCustomFields, {})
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
  const { definitions, values } = await ctx.queries.ask(GetEmploymentCustomFields, id ? { id } : {})
  const errors = Object.fromEntries(Object.entries(failure?.fields ?? {}).flatMap(([path, message]) => (path.startsWith('custom.') ? [[path.slice(7), message]] : [])))
  return { definitions, values: given ?? values, errors }
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, employeeChoices, departmentChoices, positionChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    employeeOptions(ctx),
    departmentOptions(ctx),
    positionOptions(ctx),
  ])
  const fields = [
    { value: 'number', label: __('Dönem no') },
    { value: 'employeeId', label: __('Personel'), options: employeeChoices },
    { value: 'departmentId', label: __('Departman'), options: departmentChoices },
    { value: 'positionId', label: __('Pozisyon'), options: positionChoices },
    { value: 'managerId', label: __('Yönetici'), options: employeeChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageEmployments, { grid })
  return respond.view('hr::employments/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.number, optionLabel(employeeChoices, d.employeeId), dmy(d.startDate), optionLabel(departmentChoices, d.departmentId), optionLabel(positionChoices, d.positionId), optionLabel(employeeChoices, d.managerId), statusLabel(d.status)],
      tone: stateTone(EmploymentMachine, d.status),
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  employeeId: string
  startDate: string
  departmentId: string
  positionId: string
  managerId: string
  contractType: string
  workType: string
  probationEnd: string
  sgkWorkplace: string
  sgkNo: string
  contractEnd: string
  noticeOn: string
  endDate: string
  terminationCodeId: string
  terminationReason: string
  remainingLeave?: string
  custom?: Record<string, unknown> | undefined
}

async function form(
  ctx: HttpRequestContext,
  record: EmploymentDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [employeeChoices, departmentChoices, positionChoices, terminationCodeChoices] = await Promise.all([employeeOptions(ctx), departmentOptions(ctx), positionOptions(ctx), terminationCodeOptions(ctx)])
  const open = !record || (EmploymentMachine.editable as readonly string[]).includes(record.status)
  const journey = record ? await ctx.queries.ask(GetEmploymentJourney, { id: record.id }) : null
  const personName = record ? optionLabel(employeeChoices, record.employeeId).split(' · ').pop()! : ''
  const flow = record ? await process(ctx, record) : { steps: [], badge: null, actions: [] }
  return respond.view(
    'hr::employments/form',
    {
      record: record ?? null,
      title: record ? personName || record.number : __('Yeni istihdam dönemi'),
      number: record ? record.number : '',
      values,
      options: {
        employeeId: withCurrent(employeeChoices, values.employeeId),
        departmentId: withCurrent(departmentChoices, values.departmentId),
        positionId: withCurrent(positionChoices, values.positionId),
        managerId: withCurrent(employeeChoices, values.managerId),
        contractType: EmploymentContractTypeOptions,
        workType: EmploymentWorkTypeOptions,
        terminationCodeId: withCurrent(terminationCodeChoices, values.terminationCodeId),
      },
      editable: record ? canUpdate && open : canCreate,
      deletable: !!record && canDelete && record.status === EmploymentMachine.initial,
      ...flow,
      // Çıkış listesi açıkken aynı uyarılar adım olarak görünür.
      warnings: record && journey?.phase !== 'exit' ? await ctx.queries.ask(GetEmploymentWarnings, { id: record.id }) : [],
      journey: journey && {
        phase: journey.phase,
        todos: journey.steps.filter((s) => s.state !== 'done').map((s) => ({ tone: s.state === 'late' ? 'danger' : s.state === 'todo' ? 'warning' : 'info', title: s.title, detail: s.detail, action: s.href ? { text: s.action, href: s.href } : null })),
        done: journey.steps.filter((s) => s.state === 'done').map((s) => s.title),
        waiting: journey.steps.filter((s) => s.state === 'late' || s.state === 'todo').length,
      },
      customFields: await customSection(ctx, record?.id, values.custom, extra.failure),
      ...extra,
      links: {
        index: ctx.url(`${PREFIX}.index`),
        action: record ? ctx.url(`${PREFIX}.update`, { id: record.id }) : ctx.url(`${PREFIX}.store`),
        remove: record ? ctx.url(`${PREFIX}.delete`, { id: record.id }) : '',
        exit: record?.status === 'active' ? ctx.url(`${PREFIX}.exit`, { id: record.id }) : '',
        certificate: record && record.status !== 'draft' ? ctx.url(`${PREFIX}.certificate`, { id: record.id }) : '',
        employee: record ? ctx.url('employees.show', { id: record.employeeId }) : '',
        act: (t: string) => (record ? ctx.url(`${PREFIX}.${t}`, { id: record.id }) : ''),
      },
    },
    status
  )
}

const valuesOf = (d: EmploymentDto): Values => ({
  employeeId: d.employeeId ?? '',
  startDate: d.startDate ?? '',
  departmentId: d.departmentId ?? '',
  positionId: d.positionId ?? '',
  managerId: d.managerId ?? '',
  contractType: d.contractType ?? '',
  workType: d.workType ?? '',
  probationEnd: d.probationEnd ?? '',
  sgkWorkplace: d.sgkWorkplace,
  sgkNo: d.sgkNo,
  contractEnd: d.contractEnd ?? '',
  noticeOn: d.noticeOn ?? '',
  endDate: d.endDate ?? '',
  terminationCodeId: d.terminationCodeId ?? '',
  terminationReason: d.terminationReason,
  remainingLeave: d.remainingLeave ?? '',
})

const read = (ctx: HttpRequestContext): Values => ({
  employeeId: str(ctx.body.employeeId),
  startDate: str(ctx.body.startDate),
  departmentId: str(ctx.body.departmentId),
  positionId: str(ctx.body.positionId),
  managerId: str(ctx.body.managerId),
  contractType: str(ctx.body.contractType),
  workType: str(ctx.body.workType),
  probationEnd: str(ctx.body.probationEnd),
  sgkWorkplace: str(ctx.body.sgkWorkplace),
  sgkNo: str(ctx.body.sgkNo),
  contractEnd: str(ctx.body.contractEnd),
  noticeOn: str(ctx.body.noticeOn),
  endDate: str(ctx.body.endDate),
  terminationCodeId: str(ctx.body.terminationCodeId),
  terminationReason: str(ctx.body.terminationReason),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.employeeId ? { employeeId: v.employeeId } : {}),
    ...(v.startDate ? { startDate: v.startDate } : {}),
    ...(v.departmentId ? { departmentId: v.departmentId } : {}),
    ...(v.positionId ? { positionId: v.positionId } : {}),
    ...(v.managerId ? { managerId: v.managerId } : {}),
    ...(v.contractType ? { contractType: v.contractType } : {}),
    ...(v.workType ? { workType: v.workType } : {}),
    ...(v.probationEnd ? { probationEnd: v.probationEnd } : {}),
    sgkWorkplace: v.sgkWorkplace,
    sgkNo: v.sgkNo,
    ...(v.contractEnd ? { contractEnd: v.contractEnd } : {}),
    ...(v.noticeOn ? { noticeOn: v.noticeOn } : {}),
    ...(v.endDate ? { endDate: v.endDate } : {}),
    ...(v.terminationCodeId ? { terminationCodeId: v.terminationCodeId } : {}),
    terminationReason: v.terminationReason,
    ...(v.custom ? { custom: v.custom } : {}),
  }) as EmploymentInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  startDate: localDate(new Date()),
  contractType: 'indefinite',
  workType: 'full',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, { ...defaults(), employeeId: str(ctx.query.employeeId) }, {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    const record = await ctx.commands.dispatch(CreateEmployment, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetEmployment, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : ctx.query.saved === 'hired' ? { saved: __('Personel kartı ve istihdam dönemi açıldı. İşe başlayana kadar yapılacaklar aşağıda.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetEmployment, { id: ctx.params.id! })
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    await ctx.commands.dispatch(UpdateEmployment, {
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
  const record = await ctx.queries.ask(GetEmployment, { id: ctx.params.id! })
  return respond.view('hr::employments/delete', {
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
    const record = await ctx.queries.ask(GetEmployment, { id: ctx.params.id! })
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
    await ctx.commands.dispatch(DeleteEmployment, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetEmployment, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
