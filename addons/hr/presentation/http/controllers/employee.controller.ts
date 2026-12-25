/** İnsan kaynakları · Personeller: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, NotFoundError } from '@atlas/kernel'
import { gridPage, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateEmployee,
  DeleteEmployee,
  GetEmployee,
  ListEmployees,
  UpdateEmployee,
  EmployeeStageOptions,
  EmployeeGenderOptions,
  EmployeeMaritalStatusOptions,
  ListDepartments,
  ListPositions,
  ListEmployeeLinkChoices,
  GetEmployeeCustomFields,
  GetEmployeeTimeline,
  EmployeePanel,
  DisabilityDegreeOptions,
  GetEmployeeIdentity,
  GetLeaveBalance,
  RecordIdentityView,
  RevealEmployeeIdentity,
  UpdateEmployeeIdentity,
  type EmployeeDto,
  type EmployeeInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'employees'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('hr.employee.create'), ctx.can('hr.employee.update'), ctx.can('hr.employee.delete')])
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

/** Kullanıcı listesini göremeyen kullanıcı kaydı yine de kendine alabilir. */
const withMe = (ctx: HttpRequestContext, options: Option[]): Option[] =>
  !ctx.userId || options.some((o) => o.value === ctx.userId) ? options : [{ value: ctx.userId, label: 'Ben' }, ...options]

const departmentOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListDepartments, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const positionOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListPositions, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const employeeOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListEmployees, {})).map((d) => ({ value: d.id, label: [d.number, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListEmployeeLinkChoices, { source: 'baseUser' }))
/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canReport, canExport] = await Promise.all([ctx.can('hr.employee.report'), ctx.can('hr.employee.export')])
  return [
    ...(canReport ? [{ text: 'Personel raporu', icon: 'ti ti-chart-bar', href: ctx.url(`${PREFIX}.report-headcount`) }] : []),
    ...(canExport
      ? [{ text: 'Dışa aktar', icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}

/** Listenin öbür görünümleri ve "yalnızca benimkiler" süzgeci */
export function employeeViews(ctx: HttpRequestContext, current: 'index' | 'board' | 'calendar') {
  const mine = ctx.query.mine === '1'
  const href = (name: string, own: boolean) => `${ctx.url(`${PREFIX}.${name}`)}${own ? '?mine=1' : ''}`
  const views = [
    { name: 'index', text: 'Liste', icon: 'ti ti-list' },
  ]
  return [
    ...views.filter((v) => v.name !== current).map((v) => ({ text: v.text, icon: v.icon, href: href(v.name, mine) })),
    { text: mine ? 'Tümünü göster' : 'Yalnızca kendi kaydım', icon: mine ? 'ti ti-users' : 'ti ti-user', href: href(current, !mine) },
  ]
}
/** Süzgeç açıksa yalnızca oturumdaki kullanıcının kayıtları */
export const employeeMine = <T extends { readonly userId: string | null }>(ctx: HttpRequestContext, rows: T[]): T[] =>
  ctx.query.mine === '1' ? rows.filter((d) => d.userId === ctx.userId) : rows

/**
 * Formdan gelen `custom[kod]` değerleri: çoklu seçim liste, diğerleri tek değer (evet/hayırda gizli "false"
 * ile işaretli kutunun son değeri). Şirketin tanımı yoksa gönderilmez.
 */
async function customInput(ctx: HttpRequestContext): Promise<Record<string, unknown> | undefined> {
  const { definitions } = await ctx.queries.ask(GetEmployeeCustomFields, {})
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
  const { definitions, values } = await ctx.queries.ask(GetEmployeeCustomFields, id ? { id } : {})
  const errors = Object.fromEntries(Object.entries(failure?.fields ?? {}).flatMap(([path, message]) => (path.startsWith('custom.') ? [[path.slice(7), message]] : [])))
  return { definitions, values: given ?? values, errors }
}

/** Kaydın geçmişi, ekrandaki biçimiyle */
const timelineOf = async (ctx: HttpRequestContext, id: string) =>
  (await ctx.queries.ask(GetEmployeeTimeline, { id })).map((e) => ({
    icon: e.icon,
    title: e.title,
    text: [e.by ?? 'Sistem', e.text].filter(Boolean).join(' · '),
    time: new Date(e.at).toLocaleString('tr-TR', { timeZone: 'Europe/Istanbul', dateStyle: 'short', timeStyle: 'short' }),
  }))


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [all, [canCreate], reports, departmentChoices, positionChoices] = await Promise.all([
    ctx.queries.ask(ListEmployees, {}),
    can(ctx),
    outputs(ctx),
    departmentOptions(ctx),
    positionOptions(ctx),
  ])
  const rows = employeeMine(ctx, all)
  return respond.view('hr::employees/index', {
    canCreate,
    views: employeeViews(ctx, 'index'),
    reports,
    ...gridPage(
      ctx.query,
      rows.map((d) => ({
        id: d.id,
        cells: [d.number, d.name, optionLabel(EmployeeStageOptions, d.stage), optionLabel(departmentChoices, d.departmentId), optionLabel(positionChoices, d.positionId), d.hiredOn ? d.hiredOn.split('-').reverse().join('.') : ''],
      })),
      [
        { value: 'number', label: 'Sicil no', text: (r) => r.cells[0]! },
        { value: 'name', label: 'Ad soyad', text: (r) => r.cells[1]! },
        { value: 'departmentId', label: 'Departman', text: (r) => r.cells[3]! },
        { value: 'positionId', label: 'Pozisyon', text: (r) => r.cells[4]! },
      ]
    ),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  name?: string
  firstName: string
  lastName: string
  stage?: string
  departmentId?: string
  positionId?: string
  managerId?: string
  hiredOn?: string
  leftOn?: string
  birthDate: string
  gender: string
  maritalStatus: string
  childrenCount: string
  email: string
  phone: string
  address: string
  emergencyName: string
  emergencyPhone: string
  userId: string
  notes: string
  custom?: Record<string, unknown> | undefined
}

/** İzin taleplerinin kayıt kuralı personelinkinden dar olabilir; görülemeyen bakiye gösterilmez. */
async function leaveBalance(ctx: HttpRequestContext, employeeId: string) {
  try {
    return await ctx.queries.ask(GetLeaveBalance, { employeeId })
  } catch (error) {
    if (error instanceof NotFoundError) return null
    throw error
  }
}

async function form(
  ctx: HttpRequestContext,
  record: EmployeeDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [departmentChoices, positionChoices, employeeChoices, baseUserChoices] = await Promise.all([departmentOptions(ctx), positionOptions(ctx), employeeOptions(ctx), baseUserOptions(ctx)])
  const canLeave = await ctx.can('hr.leave-request.read')
  const panels = record ? await ctx.panels(EmployeePanel, { employeeId: record.id }) : []
  return respond.view(
    'hr::employees/form',
    {
      record: record ?? null,
      title: record ? record.name : 'Yeni personel',
      number: record ? record.number : '',
      values,
      options: {
        stage: EmployeeStageOptions,
        departmentId: withCurrent(departmentChoices, values.departmentId),
        positionId: withCurrent(positionChoices, values.positionId),
        managerId: withCurrent(employeeChoices, values.managerId),
        gender: EmployeeGenderOptions,
        maritalStatus: EmployeeMaritalStatusOptions,
        userId: withCurrent(withMe(ctx, baseUserChoices), values.userId),
      },
      editable: record ? canUpdate : canCreate,
      deletable: !!record && canDelete,
      panels,
      identity: record ? await ctx.queries.ask(GetEmployeeIdentity, { employeeId: record.id }) : null,
      balance: record?.stage === 'active' && canLeave ? await leaveBalance(ctx, record.id) : null,
      canSensitive: !!record && (await ctx.can('hr.employee.sensitive')),
      canEmploy: !!record && record.stage !== 'active' && (await ctx.can('hr.employment.create')),
      canLeave: record?.stage === 'active' && (await ctx.can('hr.leave-request.create')),
      customFields: await customSection(ctx, record?.id, values.custom, extra.failure),
      timeline: record ? await timelineOf(ctx, record.id) : [],
      ...extra,
      links: {
        index: ctx.url(`${PREFIX}.index`),
        action: record ? ctx.url(`${PREFIX}.update`, { id: record.id }) : ctx.url(`${PREFIX}.store`),
        identity: record ? ctx.url(`${PREFIX}.identity`, { id: record.id }) : '',
        employ: record ? `${ctx.url('employments.new')}?employeeId=${record.id}` : '',
        leave: record ? `${ctx.url('leave-requests.new')}?employeeId=${record.id}` : '',
        remove: record ? ctx.url(`${PREFIX}.delete`, { id: record.id }) : '',
      },
    },
    status
  )
}

const valuesOf = (d: EmployeeDto): Values => ({
  name: d.name,
  firstName: d.firstName,
  lastName: d.lastName,
  stage: d.stage ?? '',
  departmentId: d.departmentId ?? '',
  positionId: d.positionId ?? '',
  managerId: d.managerId ?? '',
  hiredOn: d.hiredOn ?? '',
  leftOn: d.leftOn ?? '',
  birthDate: d.birthDate ?? '',
  gender: d.gender ?? '',
  maritalStatus: d.maritalStatus ?? '',
  childrenCount: d.childrenCount === null ? '' : String(d.childrenCount),
  email: d.email,
  phone: d.phone,
  address: d.address,
  emergencyName: d.emergencyName,
  emergencyPhone: d.emergencyPhone,
  userId: d.userId ?? '',
  notes: d.notes,
})

const read = (ctx: HttpRequestContext): Values => ({
  firstName: str(ctx.body.firstName),
  lastName: str(ctx.body.lastName),
  birthDate: str(ctx.body.birthDate),
  gender: str(ctx.body.gender),
  maritalStatus: str(ctx.body.maritalStatus),
  childrenCount: str(ctx.body.childrenCount),
  email: str(ctx.body.email),
  phone: str(ctx.body.phone),
  address: str(ctx.body.address),
  emergencyName: str(ctx.body.emergencyName),
  emergencyPhone: str(ctx.body.emergencyPhone),
  userId: str(ctx.body.userId),
  notes: str(ctx.body.notes),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    firstName: v.firstName,
    lastName: v.lastName,
    ...(v.birthDate ? { birthDate: v.birthDate } : {}),
    ...(v.gender ? { gender: v.gender } : {}),
    ...(v.maritalStatus ? { maritalStatus: v.maritalStatus } : {}),
    ...(v.childrenCount ? { childrenCount: Number(v.childrenCount) } : {}),
    email: v.email,
    phone: v.phone,
    address: v.address,
    emergencyName: v.emergencyName,
    emergencyPhone: v.emergencyPhone,
    ...(v.userId ? { userId: v.userId } : {}),
    notes: v.notes,
    ...(v.custom ? { custom: v.custom } : {}),
  }) as EmployeeInput

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, {}, {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    const record = await ctx.commands.dispatch(CreateEmployee, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetEmployee, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: 'Kaydedildi.' } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetEmployee, { id: ctx.params.id! })
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    await ctx.commands.dispatch(UpdateEmployee, {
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
  const record = await ctx.queries.ask(GetEmployee, { id: ctx.params.id! })
  return respond.view('hr::employees/delete', {
    record,
    title: record.name,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteEmployee, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetEmployee, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}

/** Kimlik bilgileri: açık değerler yalnızca POST ile gelir ve her gösterim denetim kaydına yazılır. */
async function identityPage(ctx: HttpRequestContext, given?: { values: Record<string, string>; failure: FormFailure }): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetEmployee, { id: ctx.params.id! })
  await ctx.commands.dispatch(RecordIdentityView, { employeeId: record.id })
  const identity = await ctx.queries.ask(RevealEmployeeIdentity, { employeeId: record.id })
  return respond.view(
    'hr::employees/identity',
    {
      record,
      version: given ? Number(ctx.body.version) || 0 : identity.version,
      values: given?.values ?? identity,
      failure: given?.failure,
      options: { disabilityDegree: DisabilityDegreeOptions },
      links: { show: ctx.url(`${PREFIX}.show`, { id: record.id }), index: ctx.url(`${PREFIX}.index`), action: ctx.url(`${PREFIX}.identity-update`, { id: record.id }) },
    },
    given ? 422 : undefined
  )
}
export const identity = (ctx: HttpRequestContext) => identityPage(ctx)

export async function updateIdentity(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values = { nationalId: str(ctx.body.nationalId), iban: str(ctx.body.iban), disabilityDegree: str(ctx.body.disabilityDegree) }
  try {
    await ctx.commands.dispatch(UpdateEmployeeIdentity, { employeeId: ctx.params.id!, version: Number(ctx.body.version) || 0, ...values })
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: ctx.params.id! })}?saved=1`)
  } catch (error) {
    return identityPage(ctx, { values, failure: formFailure(error) })
  }
}
