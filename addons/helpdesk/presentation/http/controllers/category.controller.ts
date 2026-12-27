/** Destek · Kategoriler: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { gridPage, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateCategory,
  DeleteCategory,
  GetCategory,
  ListCategories,
  UpdateCategory,
  CategoryDefaultPriorityOptions,
  ListTeams,
  type CategoryDto,
  type CategoryInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'categories'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('helpdesk.category.create'), ctx.can('helpdesk.category.update'), ctx.can('helpdesk.category.delete')])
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

const categoryOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListCategories, {})).map((d) => ({ value: d.id, label: d.name || d.id }))
  )
const teamOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListTeams, {})).map((d) => ({ value: d.id, label: d.name || d.id }))
  )

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [rows, [canCreate], categoryChoices, teamChoices] = await Promise.all([
    ctx.queries.ask(ListCategories, {}),
    can(ctx),
    categoryOptions(ctx),
    teamOptions(ctx),
  ])
  return respond.view('helpdesk::categories/index', {
    canCreate,
    ...gridPage(
      ctx.query,
      rows.map((d) => ({
        id: d.id,
        cells: [d.name, optionLabel(categoryChoices, d.parentId), optionLabel(teamChoices, d.defaultTeamId), optionLabel(CategoryDefaultPriorityOptions, d.defaultPriority), d.active ? __('Evet') : __('Hayır')],
      })),
      [
        { value: 'name', label: __('Kategori'), text: (r) => r.cells[0]! },
        { value: 'parentId', label: __('Üst kategori'), text: (r) => r.cells[1]! },
        { value: 'defaultTeamId', label: __('Varsayılan ekip'), text: (r) => r.cells[2]! },
      ]
    ),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  name: string
  parentId: string
  defaultTeamId: string
  defaultPriority: string
  active: string
}

async function form(
  ctx: HttpRequestContext,
  record: CategoryDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [categoryChoices, teamChoices] = await Promise.all([categoryOptions(ctx), teamOptions(ctx)])
  return respond.view(
    'helpdesk::categories/form',
    {
      record: record ?? null,
      title: record ? record.name : __('Yeni kategori'),
      number: record ? record.name : '',
      values,
      options: {
        parentId: withCurrent(categoryChoices, values.parentId),
        defaultTeamId: withCurrent(teamChoices, values.defaultTeamId),
        defaultPriority: CategoryDefaultPriorityOptions,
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

const valuesOf = (d: CategoryDto): Values => ({
  name: d.name,
  parentId: d.parentId ?? '',
  defaultTeamId: d.defaultTeamId ?? '',
  defaultPriority: d.defaultPriority ?? '',
  active: d.active ? 'true' : '',
})

const read = (ctx: HttpRequestContext): Values => ({
  name: str(ctx.body.name),
  parentId: str(ctx.body.parentId),
  defaultTeamId: str(ctx.body.defaultTeamId),
  defaultPriority: str(ctx.body.defaultPriority),
  active: flag(ctx.body.active) ? 'true' : '',
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    name: v.name,
    ...(v.parentId ? { parentId: v.parentId } : {}),
    ...(v.defaultTeamId ? { defaultTeamId: v.defaultTeamId } : {}),
    ...(v.defaultPriority ? { defaultPriority: v.defaultPriority } : {}),
    active: v.active === 'true',
  }) as CategoryInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  active: 'true',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateCategory, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetCategory, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetCategory, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateCategory, {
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
  const record = await ctx.queries.ask(GetCategory, { id: ctx.params.id! })
  return respond.view('helpdesk::categories/delete', {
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
    await ctx.commands.dispatch(DeleteCategory, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetCategory, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
