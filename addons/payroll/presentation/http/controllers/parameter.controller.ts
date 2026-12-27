/** Bordro · Yasal parametreler: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { __, translated } from '@atlas/kernel'
import { pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateParameter,
  LoadParameterPack,
  DeleteParameter,
  GetParameter,
  PageParameters,
  UpdateParameter,
  ParameterNameOptions,
  type ParameterDto,
  type ParameterInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'parameters'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('payroll.parameter.create'), ctx.can('payroll.parameter.update'), ctx.can('payroll.parameter.delete')])
const dmy = (iso: string | null) => (iso ? iso.split('-').reverse().join('.') : '')
interface Option {
  readonly value: string
  readonly label: string
}
const optionLabel = (options: readonly Option[], value: string | null) =>
  options.find((o) => o.value === value)?.label ?? ''

/** Hızlı süzgecin alanları */
const FIELDS = translated([
  { value: 'value', label: 'Değer' },
  { value: 'source', label: 'Dayanak' },
])

/** Hazır paketteki eksik değerleri ekler; var olanlar değişmez. */
export async function loadPack(ctx: HttpRequestContext): Promise<HttpResponse> {
  const { added, skipped } = await ctx.commands.dispatch(LoadParameterPack, {})
  return respond.redirect(`${ctx.url(`${PREFIX}.index`)}?added=${added}&skipped=${skipped}`)
}

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate]] = await Promise.all([
    can(ctx),
  ])
  const grid = pageRequest(ctx.query, FIELDS)
  const page = await ctx.queries.ask(PageParameters, { grid })
  return respond.view('payroll::parameters/index', {
    canCreate,
    saved: ctx.query.added === undefined ? '' : __('{added} kayıt eklendi, {skipped} kayıt zaten vardı. Dayanak sütununda "denetleyin" yazan değerleri kullanmadan önce karşılaştırın.', { added: Number(ctx.query.added) || 0, skipped: Number(ctx.query.skipped) || 0 }),
    ...pageGrid(grid, page, FIELDS, (d) => ({
      id: d.id,
      cells: [optionLabel(ParameterNameOptions, d.name), dmy(d.validFrom), dmy(d.validTo), d.value, d.source],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), pack: ctx.url(`${PREFIX}.pack`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  name: string
  validFrom: string
  validTo: string
  value: string
  source: string
}

async function form(
  ctx: HttpRequestContext,
  record: ParameterDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  return respond.view(
    'payroll::parameters/form',
    {
      record: record ?? null,
      title: record ? record.source : __('Yeni yasal parametre'),
      number: record ? record.value : '',
      values,
      options: {
        name: ParameterNameOptions,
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

const valuesOf = (d: ParameterDto): Values => ({
  name: d.name ?? '',
  validFrom: d.validFrom ?? '',
  validTo: d.validTo ?? '',
  value: d.value,
  source: d.source,
})

const read = (ctx: HttpRequestContext): Values => ({
  name: str(ctx.body.name),
  validFrom: str(ctx.body.validFrom),
  validTo: str(ctx.body.validTo),
  value: str(ctx.body.value),
  source: str(ctx.body.source),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.name ? { name: v.name } : {}),
    ...(v.validFrom ? { validFrom: v.validFrom } : {}),
    ...(v.validTo ? { validTo: v.validTo } : {}),
    value: v.value,
    source: v.source,
  }) as ParameterInput

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, {}, {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateParameter, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetParameter, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetParameter, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateParameter, {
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
  const record = await ctx.queries.ask(GetParameter, { id: ctx.params.id! })
  return respond.view('payroll::parameters/delete', {
    record,
    title: record.source,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteParameter, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetParameter, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
