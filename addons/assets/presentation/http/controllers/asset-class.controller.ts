/** Sabit kıymetler · Kıymet sınıfları: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { __ } from '@atlas/kernel'
import { gridPage, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateAssetClass,
  DeleteAssetClass,
  GetAssetClass,
  ListClasses,
  UpdateAssetClass,
  DefaultClasses,
  LoadDefaultClasses,
  AssetClassDefaultMethodOptions,
  AssetAccountGroupOptions,
  GetAssetClassCustomFields,
  type AssetClassDto,
  type AssetClassInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'classes'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('assets.asset-class.create'), ctx.can('assets.asset-class.update'), ctx.can('assets.asset-class.delete')])
interface Option {
  readonly value: string
  readonly label: string
}
const optionLabel = (options: readonly Option[], value: string | null) =>
  options.find((o) => o.value === value)?.label ?? ''
/**
 * Formdan gelen `custom[kod]` değerleri: çoklu seçim liste, diğerleri tek değer (evet/hayırda gizli "false"
 * ile işaretli kutunun son değeri). Şirketin tanımı yoksa gönderilmez.
 */
async function customInput(ctx: HttpRequestContext): Promise<Record<string, unknown> | undefined> {
  const { definitions } = await ctx.queries.ask(GetAssetClassCustomFields, {})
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
  const { definitions, values } = await ctx.queries.ask(GetAssetClassCustomFields, id ? { id } : {})
  const errors = Object.fromEntries(Object.entries(failure?.fields ?? {}).flatMap(([path, message]) => (path.startsWith('custom.') ? [[path.slice(7), message]] : [])))
  return { definitions, values: given ?? values, errors }
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [rows, [canCreate]] = await Promise.all([
    ctx.queries.ask(ListClasses, {}),
    can(ctx),
  ])
  return respond.view('assets::classes/index', {
    canCreate,
    // Kodu listede olmayan hazır kayıt varsa düğme görünür.
    loadable: canCreate && DefaultClasses.some((s) => !rows.some((d) => d.code === s.code)),
    ...gridPage(
      ctx.query,
      rows.map((d) => ({
        id: d.id,
        cells: [d.code, d.name, d.defaultLifeMonths === null ? '' : String(d.defaultLifeMonths), optionLabel(AssetClassDefaultMethodOptions, d.defaultMethod), optionLabel(AssetAccountGroupOptions, d.accountRoleSet), d.isIntangible ? __('Evet') : __('Hayır')],
      })),
      [
        { value: 'code', label: __('Kod'), text: (r) => r.cells[0]! },
        { value: 'name', label: __('Ad'), text: (r) => r.cells[1]! },
        { value: 'accountRoleSet', label: __('Muhasebe hesap grubu'), text: (r) => r.cells[4]! },
      ]
    ),
    links: { create: ctx.url(`${PREFIX}.new`), defaults: ctx.url(`${PREFIX}.defaults`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  code: string
  name: string
  defaultLifeMonths: string
  defaultMethod: string
  accountRoleSet: string
  isIntangible: string
  notes: string
  custom?: Record<string, unknown> | undefined
}

async function form(
  ctx: HttpRequestContext,
  record: AssetClassDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  return respond.view(
    'assets::classes/form',
    {
      record: record ?? null,
      title: record ? record.name : __('Yeni kıymet sınıfı'),
      number: record ? record.code : '',
      values,
      options: {
        defaultMethod: AssetClassDefaultMethodOptions,
        accountRoleSet: AssetAccountGroupOptions,
      },
      editable: record ? canUpdate : canCreate,
      deletable: !!record && canDelete,
      customFields: await customSection(ctx, record?.id, values.custom, extra.failure),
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

const valuesOf = (d: AssetClassDto): Values => ({
  code: d.code,
  name: d.name,
  defaultLifeMonths: d.defaultLifeMonths === null ? '' : String(d.defaultLifeMonths),
  defaultMethod: d.defaultMethod ?? '',
  accountRoleSet: d.accountRoleSet,
  isIntangible: d.isIntangible ? 'true' : '',
  notes: d.notes,
})

const read = (ctx: HttpRequestContext): Values => ({
  code: str(ctx.body.code),
  name: str(ctx.body.name),
  defaultLifeMonths: str(ctx.body.defaultLifeMonths),
  defaultMethod: str(ctx.body.defaultMethod),
  accountRoleSet: str(ctx.body.accountRoleSet),
  isIntangible: flag(ctx.body.isIntangible) ? 'true' : '',
  notes: str(ctx.body.notes),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    code: v.code,
    name: v.name,
    ...(v.defaultLifeMonths ? { defaultLifeMonths: Number(v.defaultLifeMonths) } : {}),
    ...(v.defaultMethod ? { defaultMethod: v.defaultMethod } : {}),
    ...(v.accountRoleSet ? { accountRoleSet: v.accountRoleSet } : {}),
    isIntangible: v.isIntangible === 'true',
    notes: v.notes,
    ...(v.custom ? { custom: v.custom } : {}),
  }) as AssetClassInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  defaultMethod: 'straight',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function loadDefaults(ctx: HttpRequestContext): Promise<HttpResponse> {
  await ctx.commands.dispatch(LoadDefaultClasses, {})
  return respond.redirect(ctx.url(`${PREFIX}.index`))
}

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    const record = await ctx.commands.dispatch(CreateAssetClass, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetAssetClass, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetAssetClass, { id: ctx.params.id! })
  const v = { ...read(ctx), custom: await customInput(ctx) }
  try {
    await ctx.commands.dispatch(UpdateAssetClass, {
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
  const record = await ctx.queries.ask(GetAssetClass, { id: ctx.params.id! })
  return respond.view('assets::classes/delete', {
    record: { ...record, accountRoleSet: optionLabel(AssetAccountGroupOptions, record.accountRoleSet) },
    title: record.name,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteAssetClass, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetAssetClass, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
