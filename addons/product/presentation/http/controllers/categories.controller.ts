/** Kurulum · Kategoriler (Modül Kitapçığı product, "Ekranlar ve menü"). */
import { __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateCategory,
  ListCategories,
  ListTaxGroups,
  UpdateCategory,
  type CategoryDto,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const SETTINGS = 'product.settings.manage'

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [categories, canManage] = await Promise.all([ctx.queries.ask(ListCategories, {}), ctx.can(SETTINGS)])
  return respond.view('product::categories/index', {
    categories,
    canManage,
    saved: ctx.query.saved === '1' ? __('Kategori kaydedildi.') : '',
    links: { create: ctx.url('categories.new'), show: (id: string) => ctx.url('categories.show', { id }) },
  })
}

async function form(
  ctx: HttpRequestContext,
  data: { category?: CategoryDto; values: Record<string, unknown> },
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [categories, canManage, taxGroups] = await Promise.all([
    ctx.queries.ask(ListCategories, {}),
    ctx.can(SETTINGS),
    ctx.queries.ask(ListTaxGroups, {}),
  ])
  const self = data.category
  // Kendisi ve alt kategorileri üst olarak sunulmaz.
  const below = (c: CategoryDto) => !!self && (c.id === self.id || c.path.startsWith(`${self.path} / `))
  return respond.view(
    'product::categories/form',
    {
      ...data,
      ...extra,
      canManage,
      taxGroupOptions: taxGroups.map((g) => ({ value: g.id, label: g.name, sublabel: g.code })),
      parentOptions: categories.filter((c) => !below(c)).map((c) => ({ value: c.id, label: c.path, sublabel: c.code })),
      links: {
        index: ctx.url('categories.index'),
        action: self ? ctx.url('categories.update', { id: self.id }) : ctx.url('categories.store'),
        products: self ? `${ctx.url('products.index')}?category=${self.id}` : '',
      },
    },
    status
  )
}

const values = (ctx: HttpRequestContext) => ({
  code: str(ctx.body.code),
  name: str(ctx.body.name),
  parentId: str(ctx.body.parentId),
  defaultTaxGroupId: str(ctx.body.defaultTaxGroupId),
})

const input = (v: ReturnType<typeof values>) => ({
  code: v.code,
  name: v.name,
  ...(v.parentId ? { parentId: v.parentId } : {}),
  ...(v.defaultTaxGroupId ? { defaultTaxGroupId: v.defaultTaxGroupId } : {}),
})

export const create = (ctx: HttpRequestContext) => form(ctx, { values: {} }, {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = values(ctx)
  try {
    await ctx.commands.dispatch(CreateCategory, input(v))
    return respond.redirect(`${ctx.url('categories.index')}?saved=1`)
  } catch (error) {
    return form(ctx, { values: v }, { failure: formFailure(error) }, 422)
  }
}

const find = async (ctx: HttpRequestContext) =>
  (await ctx.queries.ask(ListCategories, {})).find((c) => c.id === ctx.params.id)

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const category = await find(ctx)
  if (!category) return respond.redirect(ctx.url('categories.index'))
  return form(
    ctx,
    {
      category,
      values: { ...category, parentId: category.parentId ?? '', defaultTaxGroupId: category.defaultTaxGroupId ?? '' },
    },
    ctx.query.saved === '1' ? { saved: __('Kategori kaydedildi.') } : {}
  )
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = values(ctx)
  try {
    await ctx.commands.dispatch(UpdateCategory, { ...input(v), id: ctx.params.id!, version: Number(ctx.body.version) })
    return respond.redirect(`${ctx.url('categories.show', { id: ctx.params.id! })}?saved=1`)
  } catch (error) {
    const category = await find(ctx)
    if (!category) return respond.redirect(ctx.url('categories.index'))
    return form(ctx, { category, values: v }, { failure: formFailure(error) }, 422)
  }
}
