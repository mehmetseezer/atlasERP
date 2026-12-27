/** İnsan kaynakları · Vardiyalar: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { __ } from '@atlas/kernel'
import { gridPage, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateShift,
  DeleteShift,
  GetShift,
  ListShifts,
  UpdateShift,
  DefaultShifts,
  LoadDefaultShifts,
  type ShiftDto,
  type ShiftInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'shifts'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('hr.shift.create'), ctx.can('hr.shift.update'), ctx.can('hr.shift.delete')])


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [rows, [canCreate]] = await Promise.all([
    ctx.queries.ask(ListShifts, {}),
    can(ctx),
  ])
  return respond.view('hr::shifts/index', {
    canCreate,
    // Kodu listede olmayan hazır kayıt varsa düğme görünür.
    loadable: canCreate && DefaultShifts.some((s) => !rows.some((d) => d.code === s.code)),
    ...gridPage(
      ctx.query,
      rows.map((d) => ({
        id: d.id,
        cells: [d.code, d.name, d.startTime, d.endTime, d.breakMinutes === null ? '' : String(d.breakMinutes), d.monday ? __('Evet') : __('Hayır')],
      })),
      [
        { value: 'code', label: __('Kod'), text: (r) => r.cells[0]! },
        { value: 'name', label: __('Vardiya adı'), text: (r) => r.cells[1]! },
        { value: 'startTime', label: __('Başlangıç saati'), text: (r) => r.cells[2]! },
        { value: 'endTime', label: __('Bitiş saati'), text: (r) => r.cells[3]! },
      ]
    ),
    links: { create: ctx.url(`${PREFIX}.new`), defaults: ctx.url(`${PREFIX}.defaults`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  code: string
  name: string
  startTime: string
  endTime: string
  breakMinutes: string
  monday: string
  tuesday: string
  wednesday: string
  thursday: string
  friday: string
  saturday: string
  sunday: string
  active: string
}

async function form(
  ctx: HttpRequestContext,
  record: ShiftDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  return respond.view(
    'hr::shifts/form',
    {
      record: record ?? null,
      title: record ? record.name : __('Yeni vardiya'),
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

const valuesOf = (d: ShiftDto): Values => ({
  code: d.code,
  name: d.name,
  startTime: d.startTime,
  endTime: d.endTime,
  breakMinutes: d.breakMinutes === null ? '' : String(d.breakMinutes),
  monday: d.monday ? 'true' : '',
  tuesday: d.tuesday ? 'true' : '',
  wednesday: d.wednesday ? 'true' : '',
  thursday: d.thursday ? 'true' : '',
  friday: d.friday ? 'true' : '',
  saturday: d.saturday ? 'true' : '',
  sunday: d.sunday ? 'true' : '',
  active: d.active ? 'true' : '',
})

const read = (ctx: HttpRequestContext): Values => ({
  code: str(ctx.body.code),
  name: str(ctx.body.name),
  startTime: str(ctx.body.startTime),
  endTime: str(ctx.body.endTime),
  breakMinutes: str(ctx.body.breakMinutes),
  monday: flag(ctx.body.monday) ? 'true' : '',
  tuesday: flag(ctx.body.tuesday) ? 'true' : '',
  wednesday: flag(ctx.body.wednesday) ? 'true' : '',
  thursday: flag(ctx.body.thursday) ? 'true' : '',
  friday: flag(ctx.body.friday) ? 'true' : '',
  saturday: flag(ctx.body.saturday) ? 'true' : '',
  sunday: flag(ctx.body.sunday) ? 'true' : '',
  active: flag(ctx.body.active) ? 'true' : '',
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    code: v.code,
    name: v.name,
    startTime: v.startTime,
    endTime: v.endTime,
    ...(v.breakMinutes ? { breakMinutes: Number(v.breakMinutes) } : {}),
    monday: v.monday === 'true',
    tuesday: v.tuesday === 'true',
    wednesday: v.wednesday === 'true',
    thursday: v.thursday === 'true',
    friday: v.friday === 'true',
    saturday: v.saturday === 'true',
    sunday: v.sunday === 'true',
    active: v.active === 'true',
  }) as ShiftInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  breakMinutes: '60',
  monday: 'true',
  tuesday: 'true',
  wednesday: 'true',
  thursday: 'true',
  friday: 'true',
  active: 'true',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function loadDefaults(ctx: HttpRequestContext): Promise<HttpResponse> {
  await ctx.commands.dispatch(LoadDefaultShifts, {})
  return respond.redirect(ctx.url(`${PREFIX}.index`))
}

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateShift, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetShift, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetShift, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateShift, {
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
  const record = await ctx.queries.ask(GetShift, { id: ctx.params.id! })
  return respond.view('hr::shifts/delete', {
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
    await ctx.commands.dispatch(DeleteShift, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetShift, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
