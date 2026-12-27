/** İnsan kaynakları · Vardiya atamaları: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { localDate, pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateShiftAssignment,
  DeleteShiftAssignment,
  GetShiftAssignment,
  PageShiftAssignments,
  UpdateShiftAssignment,
  ListEmployees,
  ListShifts,
  ListShiftAssignmentLinkChoices,
  type ShiftAssignmentDto,
  type ShiftAssignmentInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'shift-assignments'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('hr.shift-assignment.create'), ctx.can('hr.shift-assignment.update'), ctx.can('hr.shift-assignment.delete')])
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
  !value || options.some((o) => o.value === value) ? options : [...options, { value, label: __('Listede olmayan kayıt') }]

/** Kullanıcı listesini göremeyen kullanıcı kaydı yine de kendine alabilir. */
const withMe = (ctx: HttpRequestContext, options: Option[]): Option[] =>
  !ctx.userId || options.some((o) => o.value === ctx.userId) ? options : [{ value: ctx.userId, label: __('Ben') }, ...options]

const employeeOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListEmployees, {})).map((d) => ({ value: d.id, label: [d.number, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const shiftOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListShifts, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListShiftAssignmentLinkChoices, { source: 'baseUser' }))
/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canExport] = await Promise.all([ctx.can('hr.shift-assignment.export')])
  return [
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, employeeChoices, shiftChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    employeeOptions(ctx),
    shiftOptions(ctx),
  ])
  const fields = [
    { value: 'employeeId', label: __('Personel'), options: employeeChoices },
    { value: 'shiftId', label: __('Vardiya'), options: shiftChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageShiftAssignments, { grid })
  return respond.view('hr::shift-assignments/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [optionLabel(employeeChoices, d.employeeId), optionLabel(shiftChoices, d.shiftId), dmy(d.startDate), dmy(d.endDate)],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  employeeId: string
  shiftId: string
  startDate: string
  endDate: string
  plannedByUserId: string
  notes: string
}

async function form(
  ctx: HttpRequestContext,
  record: ShiftAssignmentDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [employeeChoices, shiftChoices, baseUserChoices] = await Promise.all([employeeOptions(ctx), shiftOptions(ctx), baseUserOptions(ctx)])
  return respond.view(
    'hr::shift-assignments/form',
    {
      record: record ?? null,
      title: record ? record.notes : __('Yeni vardiya ataması'),
      number: record ? record.notes : '',
      values,
      options: {
        employeeId: withCurrent(employeeChoices, values.employeeId),
        shiftId: withCurrent(shiftChoices, values.shiftId),
        plannedByUserId: withCurrent(withMe(ctx, baseUserChoices), values.plannedByUserId),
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

const valuesOf = (d: ShiftAssignmentDto): Values => ({
  employeeId: d.employeeId ?? '',
  shiftId: d.shiftId ?? '',
  startDate: d.startDate ?? '',
  endDate: d.endDate ?? '',
  plannedByUserId: d.plannedByUserId ?? '',
  notes: d.notes,
})

const read = (ctx: HttpRequestContext): Values => ({
  employeeId: str(ctx.body.employeeId),
  shiftId: str(ctx.body.shiftId),
  startDate: str(ctx.body.startDate),
  endDate: str(ctx.body.endDate),
  plannedByUserId: str(ctx.body.plannedByUserId),
  notes: str(ctx.body.notes),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.employeeId ? { employeeId: v.employeeId } : {}),
    ...(v.shiftId ? { shiftId: v.shiftId } : {}),
    ...(v.startDate ? { startDate: v.startDate } : {}),
    ...(v.endDate ? { endDate: v.endDate } : {}),
    ...(v.plannedByUserId ? { plannedByUserId: v.plannedByUserId } : {}),
    notes: v.notes,
  }) as ShiftAssignmentInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (ctx: HttpRequestContext): Partial<Values> => ({
  employeeId: str(ctx.query.employeeId),
  startDate: str(ctx.query.startDate) || localDate(new Date()),
  plannedByUserId: ctx.userId ?? '',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(ctx), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateShiftAssignment, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetShiftAssignment, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetShiftAssignment, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateShiftAssignment, {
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
  const record = await ctx.queries.ask(GetShiftAssignment, { id: ctx.params.id! })
  return respond.view('hr::shift-assignments/delete', {
    record,
    title: record.notes,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteShiftAssignment, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetShiftAssignment, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
