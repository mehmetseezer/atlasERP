/** Perakende satış · Kasalar ve ÖKC: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateRegister,
  DeleteRegister,
  GetRegister,
  PageRegisters,
  UpdateRegister,
  ListRegisterLookups,
  ListStores,
  type RegisterDto,
  type RegisterInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'registers'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('pos.register.create'), ctx.can('pos.register.update'), ctx.can('pos.register.delete')])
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

const storeOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(async () =>
    (await ctx.queries.ask(ListStores, {})).map((d) => ({ value: d.id, label: [d.code, d.name].filter(Boolean).join(' · ') || d.id }))
  )

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], storeChoices, lookups] = await Promise.all([can(ctx), storeOptions(ctx), ctx.queries.ask(ListRegisterLookups, {})])
  const fields = [
    { value: 'code', label: __('Kod') },
    { value: 'name', label: __('Ad') },
    { value: 'storeId', label: __('Mağaza'), options: storeChoices },
    { value: 'cashboxId', label: __('Nakit kasası'), options: [...lookups.cashboxes] },
    { value: 'cardAccountId', label: __('POS banka hesabı'), options: [...lookups.cardAccounts] },
    { value: 'ecrProvider', label: __('Yazar kasa bağlantısı'), options: [...lookups.ecrProviders] },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageRegisters, { grid })
  return respond.view('pos::registers/index', {
    canCreate,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.code, d.name, optionLabel(storeChoices, d.storeId), optionLabel(lookups.cashboxes, d.cashboxId), optionLabel(lookups.cardAccounts, d.cardAccountId), optionLabel(lookups.ecrProviders, d.ecrProvider)],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  code: string
  name: string
  storeId: string
  cashboxId: string
  cardAccountId: string
  ecrProvider: string
  ecrDeviceId: string
  ecrModel: string
  active: string
}

async function form(
  ctx: HttpRequestContext,
  record: RegisterDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [storeChoices, lookups] = await Promise.all([storeOptions(ctx), ctx.queries.ask(ListRegisterLookups, {})])
  return respond.view(
    'pos::registers/form',
    {
      record: record ?? null,
      title: record ? record.name : __('Yeni kasa'),
      number: record ? record.code : '',
      values,
      options: {
        storeId: withCurrent(storeChoices, values.storeId),
        cashboxId: withCurrent([...lookups.cashboxes], values.cashboxId),
        cardAccountId: withCurrent([...lookups.cardAccounts], values.cardAccountId),
        ecrProvider: withCurrent([...lookups.ecrProviders], values.ecrProvider),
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

const valuesOf = (d: RegisterDto): Values => ({
  code: d.code,
  name: d.name,
  storeId: d.storeId ?? '',
  cashboxId: d.cashboxId,
  cardAccountId: d.cardAccountId,
  ecrProvider: d.ecrProvider,
  ecrDeviceId: d.ecrDeviceId,
  ecrModel: d.ecrModel,
  active: d.active ? 'true' : '',
})

const read = (ctx: HttpRequestContext): Values => ({
  code: str(ctx.body.code),
  name: str(ctx.body.name),
  storeId: str(ctx.body.storeId),
  cashboxId: str(ctx.body.cashboxId),
  cardAccountId: str(ctx.body.cardAccountId),
  ecrProvider: str(ctx.body.ecrProvider),
  ecrDeviceId: str(ctx.body.ecrDeviceId),
  ecrModel: str(ctx.body.ecrModel),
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
    ...(v.storeId ? { storeId: v.storeId } : {}),
    cashboxId: v.cashboxId,
    cardAccountId: v.cardAccountId,
    ecrProvider: v.ecrProvider,
    ecrDeviceId: v.ecrDeviceId,
    ecrModel: v.ecrModel,
    active: v.active === 'true',
  }) as RegisterInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  active: 'true',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateRegister, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetRegister, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetRegister, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateRegister, {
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
  const record = await ctx.queries.ask(GetRegister, { id: ctx.params.id! })
  return respond.view('pos::registers/delete', {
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
    await ctx.commands.dispatch(DeleteRegister, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetRegister, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
