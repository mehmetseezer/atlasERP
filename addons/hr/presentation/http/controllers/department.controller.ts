/** İnsan kaynakları · Departmanlar: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { gridPage, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateDepartment,
  DeleteDepartment,
  GetDepartment,
  ListDepartments,
  UpdateDepartment,
  ListEmployees,
  type DepartmentDto,
  type DepartmentInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'departments'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('hr.department.create'), ctx.can('hr.department.update'), ctx.can('hr.department.delete')])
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

const departmentOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListDepartments, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const employeeOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListEmployees, {})).map((d) => ({ value: d.id, label: [d.number, d.name].filter(Boolean).join(' · ') || d.id }))
  )

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [rows, [canCreate], departmentChoices, employeeChoices] = await Promise.all([
    ctx.queries.ask(ListDepartments, {}),
    can(ctx),
    departmentOptions(ctx),
    employeeOptions(ctx),
  ])
  return respond.view('hr::departments/index', {
    canCreate,
    ...gridPage(
      ctx.query,
      rows.map((d) => ({
        id: d.id,
        cells: [d.code, d.name, optionLabel(departmentChoices, d.parentId), optionLabel(employeeChoices, d.managerId), d.costCenter, d.isActive ? __('Evet') : __('Hayır')],
      })),
      [
        { value: 'code', label: __('Kod'), text: (r) => r.cells[0]! },
        { value: 'name', label: __('Ad'), text: (r) => r.cells[1]! },
        { value: 'parentId', label: __('Üst departman'), text: (r) => r.cells[2]! },
        { value: 'managerId', label: __('Yönetici'), text: (r) => r.cells[3]! },
        { value: 'costCenter', label: __('Masraf merkezi kodu'), text: (r) => r.cells[4]! },
      ]
    ),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  code: string
  name: string
  parentId: string
  managerId: string
  costCenter: string
  isActive: string
}

async function form(
  ctx: HttpRequestContext,
  record: DepartmentDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [departmentChoices, employeeChoices] = await Promise.all([departmentOptions(ctx), employeeOptions(ctx)])
  return respond.view(
    'hr::departments/form',
    {
      record: record ?? null,
      title: record ? record.name : __('Yeni departman'),
      number: record ? record.code : '',
      values,
      options: {
        parentId: withCurrent(departmentChoices, values.parentId),
        managerId: withCurrent(employeeChoices, values.managerId),
      },
      editable: record ? canUpdate : canCreate,
      deletable: !!record && canDelete,
      ...extra,
      links: {
        index: ctx.url(`${PREFIX}.index`),
        action: record ? ctx.url(`${PREFIX}.update`, { id: record.id }) : ctx.url(`${PREFIX}.store`),
        remove: record ? ctx.url(`${PREFIX}.delete`, { id: record.id }) : '',
      },
    },
    status
  )
}

const valuesOf = (d: DepartmentDto): Values => ({
  code: d.code,
  name: d.name,
  parentId: d.parentId ?? '',
  managerId: d.managerId ?? '',
  costCenter: d.costCenter,
  isActive: d.isActive ? 'true' : '',
})

const read = (ctx: HttpRequestContext): Values => ({
  code: str(ctx.body.code),
  name: str(ctx.body.name),
  parentId: str(ctx.body.parentId),
  managerId: str(ctx.body.managerId),
  costCenter: str(ctx.body.costCenter),
  isActive: flag(ctx.body.isActive) ? 'true' : '',
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    code: v.code,
    name: v.name,
    ...(v.parentId ? { parentId: v.parentId } : {}),
    ...(v.managerId ? { managerId: v.managerId } : {}),
    costCenter: v.costCenter,
    isActive: v.isActive === 'true',
  }) as DepartmentInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  isActive: 'true',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateDepartment, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetDepartment, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetDepartment, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateDepartment, {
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
  const record = await ctx.queries.ask(GetDepartment, { id: ctx.params.id! })
  return respond.view('hr::departments/delete', {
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
    await ctx.commands.dispatch(DeleteDepartment, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetDepartment, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
