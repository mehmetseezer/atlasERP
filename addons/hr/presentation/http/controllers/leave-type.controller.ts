/** İnsan kaynakları · İzin türleri: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { __ } from '@atlas/kernel'
import { gridPage, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateLeaveType,
  DeleteLeaveType,
  GetLeaveType,
  ListLeaveTypes,
  UpdateLeaveType,
  DefaultLeaveTypes,
  LoadDefaultLeaveTypes,
  type LeaveTypeDto,
  type LeaveTypeInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'leave-types'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('hr.leave-type.create'), ctx.can('hr.leave-type.update'), ctx.can('hr.leave-type.delete')])


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [rows, [canCreate]] = await Promise.all([
    ctx.queries.ask(ListLeaveTypes, {}),
    can(ctx),
  ])
  return respond.view('hr::leave-types/index', {
    canCreate,
    // Kodu listede olmayan hazır kayıt varsa düğme görünür.
    loadable: canCreate && DefaultLeaveTypes.some((s) => !rows.some((d) => d.code === s.code)),
    ...gridPage(
      ctx.query,
      rows.map((d) => ({
        id: d.id,
        cells: [d.code, d.name, d.isPaid ? __('Evet') : __('Hayır'), d.affectsAnnual ? __('Evet') : __('Hayır'), d.requiresDocument ? __('Evet') : __('Hayır'), d.calendarDays ? __('Evet') : __('Hayır')],
      })),
      [
        { value: 'code', label: __('Kod'), text: (r) => r.cells[0]! },
        { value: 'name', label: __('Ad'), text: (r) => r.cells[1]! },
      ]
    ),
    links: { create: ctx.url(`${PREFIX}.new`), defaults: ctx.url(`${PREFIX}.defaults`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  code: string
  name: string
  isPaid: string
  affectsAnnual: string
  requiresDocument: string
  calendarDays: string
  maxDays: string
  sgkReport: string
  isActive: string
}

async function form(
  ctx: HttpRequestContext,
  record: LeaveTypeDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  return respond.view(
    'hr::leave-types/form',
    {
      record: record ?? null,
      title: record ? record.name : __('Yeni izin türü'),
      number: record ? record.code : '',
      values,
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

const valuesOf = (d: LeaveTypeDto): Values => ({
  code: d.code,
  name: d.name,
  isPaid: d.isPaid ? 'true' : '',
  affectsAnnual: d.affectsAnnual ? 'true' : '',
  requiresDocument: d.requiresDocument ? 'true' : '',
  calendarDays: d.calendarDays ? 'true' : '',
  maxDays: d.maxDays === null ? '' : String(d.maxDays),
  sgkReport: d.sgkReport ? 'true' : '',
  isActive: d.isActive ? 'true' : '',
})

const read = (ctx: HttpRequestContext): Values => ({
  code: str(ctx.body.code),
  name: str(ctx.body.name),
  isPaid: flag(ctx.body.isPaid) ? 'true' : '',
  affectsAnnual: flag(ctx.body.affectsAnnual) ? 'true' : '',
  requiresDocument: flag(ctx.body.requiresDocument) ? 'true' : '',
  calendarDays: flag(ctx.body.calendarDays) ? 'true' : '',
  maxDays: str(ctx.body.maxDays),
  sgkReport: flag(ctx.body.sgkReport) ? 'true' : '',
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
    isPaid: v.isPaid === 'true',
    affectsAnnual: v.affectsAnnual === 'true',
    requiresDocument: v.requiresDocument === 'true',
    calendarDays: v.calendarDays === 'true',
    ...(v.maxDays ? { maxDays: Number(v.maxDays) } : {}),
    sgkReport: v.sgkReport === 'true',
    isActive: v.isActive === 'true',
  }) as LeaveTypeInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  isActive: 'true',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function loadDefaults(ctx: HttpRequestContext): Promise<HttpResponse> {
  await ctx.commands.dispatch(LoadDefaultLeaveTypes, {})
  return respond.redirect(ctx.url(`${PREFIX}.index`))
}

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateLeaveType, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetLeaveType, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetLeaveType, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateLeaveType, {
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
  const record = await ctx.queries.ask(GetLeaveType, { id: ctx.params.id! })
  return respond.view('hr::leave-types/delete', {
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
    await ctx.commands.dispatch(DeleteLeaveType, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetLeaveType, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
