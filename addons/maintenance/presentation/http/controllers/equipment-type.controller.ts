/** Bakım · Ekipman türleri: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { __ } from '@atlas/kernel'
import { gridPage, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateEquipmentType,
  DeleteEquipmentType,
  GetEquipmentType,
  ListEquipmentTypes,
  UpdateEquipmentType,
  DefaultEquipmentTypes,
  LoadDefaultEquipmentTypes,
  type EquipmentTypeDto,
  type EquipmentTypeInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'equipment-types'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('maintenance.equipment-type.create'), ctx.can('maintenance.equipment-type.update'), ctx.can('maintenance.equipment-type.delete')])


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [rows, [canCreate]] = await Promise.all([
    ctx.queries.ask(ListEquipmentTypes, {}),
    can(ctx),
  ])
  return respond.view('maintenance::equipment-types/index', {
    canCreate,
    // Kodu listede olmayan hazır kayıt varsa düğme görünür.
    loadable: canCreate && DefaultEquipmentTypes.some((s) => !rows.some((d) => d.code === s.code)),
    ...gridPage(
      ctx.query,
      rows.map((d) => ({
        id: d.id,
        cells: [d.code, d.name, d.active ? __('Evet') : __('Hayır')],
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
  active: string
}

async function form(
  ctx: HttpRequestContext,
  record: EquipmentTypeDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  return respond.view(
    'maintenance::equipment-types/form',
    {
      record: record ?? null,
      title: record ? record.name : __('Yeni ekipman türü'),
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

const valuesOf = (d: EquipmentTypeDto): Values => ({
  code: d.code,
  name: d.name,
  active: d.active ? 'true' : '',
})

const read = (ctx: HttpRequestContext): Values => ({
  code: str(ctx.body.code),
  name: str(ctx.body.name),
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
    active: v.active === 'true',
  }) as EquipmentTypeInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  active: 'true',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function loadDefaults(ctx: HttpRequestContext): Promise<HttpResponse> {
  await ctx.commands.dispatch(LoadDefaultEquipmentTypes, {})
  return respond.redirect(ctx.url(`${PREFIX}.index`))
}

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateEquipmentType, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetEquipmentType, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetEquipmentType, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateEquipmentType, {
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
  const record = await ctx.queries.ask(GetEquipmentType, { id: ctx.params.id! })
  return respond.view('maintenance::equipment-types/delete', {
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
    await ctx.commands.dispatch(DeleteEquipmentType, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetEquipmentType, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
