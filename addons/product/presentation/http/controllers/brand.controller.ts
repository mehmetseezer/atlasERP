/** Ürün bilgileri · Markalar: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { __, translated } from '@atlas/kernel'
import { pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateBrand,
  DeleteBrand,
  GetBrand,
  PageBrands,
  UpdateBrand,
  type BrandDto,
  type BrandInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'brands'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('product.settings.manage'), ctx.can('product.settings.manage'), ctx.can('product.settings.manage')])


/** Hızlı süzgecin alanları */
const FIELDS = translated([
  { value: 'name', label: 'Ad' },
  { value: 'website', label: 'Web sitesi' },
])

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate]] = await Promise.all([
    can(ctx),
  ])
  const grid = pageRequest(ctx.query, FIELDS)
  const page = await ctx.queries.ask(PageBrands, { grid })
  return respond.view('product::brands/index', {
    canCreate,
    ...pageGrid(grid, page, FIELDS, (d) => ({
      id: d.id,
      cells: [d.name, d.website, d.isActive ? __('Evet') : __('Hayır')],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  name: string
  website: string
  isActive: string
}

async function form(
  ctx: HttpRequestContext,
  record: BrandDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  return respond.view(
    'product::brands/form',
    {
      record: record ?? null,
      title: record ? record.name : __('Yeni marka'),
      number: record ? record.name : '',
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

const valuesOf = (d: BrandDto): Values => ({
  name: d.name,
  website: d.website,
  isActive: d.isActive ? 'true' : '',
})

const read = (ctx: HttpRequestContext): Values => ({
  name: str(ctx.body.name),
  website: str(ctx.body.website),
  isActive: flag(ctx.body.isActive) ? 'true' : '',
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    name: v.name,
    website: v.website,
    isActive: v.isActive === 'true',
  }) as BrandInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  isActive: 'true',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateBrand, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetBrand, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetBrand, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateBrand, {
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
  const record = await ctx.queries.ask(GetBrand, { id: ctx.params.id! })
  return respond.view('product::brands/delete', {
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
    await ctx.commands.dispatch(DeleteBrand, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetBrand, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
