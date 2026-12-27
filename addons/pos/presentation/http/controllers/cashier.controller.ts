/** Perakende satış · Kasiyer yetkileri: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, ValidationError, __, numberLocale } from '@atlas/kernel'
import { pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateCashier,
  DeleteCashier,
  GetCashier,
  PageCashiers,
  SetCashierPin,
  UpdateCashier,
  CashierRoleOptions,
  ListStores,
  ListCashierLinkChoices,
  type CashierDto,
  type CashierInput,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'cashiers'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('pos.cashier.create'), ctx.can('pos.cashier.update'), ctx.can('pos.cashier.delete')])
const num = (v: string | null) => (v === null ? '' : Number(v).toLocaleString(numberLocale(), { maximumFractionDigits: 4 }))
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
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListCashierLinkChoices, { source: 'baseUser' }))

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], storeChoices, baseUserChoices] = await Promise.all([
    can(ctx),
    storeOptions(ctx),
    baseUserOptions(ctx),
  ])
  const fields = [
    { value: 'storeId', label: __('Mağaza'), options: storeChoices },
    { value: 'userId', label: __('Kullanıcı'), options: baseUserChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageCashiers, { grid })
  return respond.view('pos::cashiers/index', {
    canCreate,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [optionLabel(storeChoices, d.storeId), d.userName, optionLabel(CashierRoleOptions, d.role), num(d.discountLimit), d.hasPin ? __('Evet') : __('Hayır')],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  storeId: string
  userId: string
  role: string
  discountLimit: string
}

async function form(
  ctx: HttpRequestContext,
  record: CashierDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [storeChoices, baseUserChoices] = await Promise.all([storeOptions(ctx), baseUserOptions(ctx)])
  return respond.view(
    'pos::cashiers/form',
    {
      record: record ?? null,
      title: record ? record.userName : __('Yeni kasiyer yetkisi'),
      number: '',
      values,
      options: {
        storeId: withCurrent(storeChoices, values.storeId),
        userId: withCurrent(baseUserChoices, values.userId),
        role: CashierRoleOptions,
      },
      editable: record ? canUpdate : canCreate,
      pinUrl: record?.role === 'manager' && (await ctx.can('pos.cashier.set-pin')) ? ctx.url(`${PREFIX}.pin`, { id: record.id }) : '',
      system: record ? { hasPin: record.hasPin ? __('Evet') : __('Hayır') } : {},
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

const valuesOf = (d: CashierDto): Values => ({
  storeId: d.storeId ?? '',
  userId: d.userId ?? '',
  role: d.role ?? '',
  discountLimit: d.discountLimit ?? '',
})

const read = (ctx: HttpRequestContext): Values => ({
  storeId: str(ctx.body.storeId),
  userId: str(ctx.body.userId),
  role: str(ctx.body.role),
  discountLimit: str(ctx.body.discountLimit),
})

/**
 * Form değerlerini komut girdisine çevirir; boş sayı ve tarih alanları gönderilmez. Tür dönüşümü
 * yalnızca biçimdir: asıl doğrulama komutun validate adımındadır (eksik zorunlu alan 422 döner).
 */
const inputOf = (v: Values) =>
  ({
    ...(v.storeId ? { storeId: v.storeId } : {}),
    ...(v.userId ? { userId: v.userId } : {}),
    ...(v.role ? { role: v.role } : {}),
    ...(v.discountLimit ? { discountLimit: v.discountLimit } : {}),
  }) as CashierInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  role: 'cashier',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateCashier, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetCashier, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetCashier, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateCashier, {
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
  const record = await ctx.queries.ask(GetCashier, { id: ctx.params.id! })
  return respond.view('pos::cashiers/delete', {
    record,
    title: __('Kasiyer yetkisi'),
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteCashier, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetCashier, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}

/** Yöneticinin kasadaki onay PIN'i; boş gönderilirse kaldırılır. */
export async function setPin(ctx: HttpRequestContext): Promise<HttpResponse> {
  const id = ctx.params.id!
  const pin = str(ctx.body.pin)
  try {
    if (pin !== str(ctx.body.pinAgain)) throw new ValidationError(__('PIN tekrarı tutmuyor.'), [{ path: 'pin', message: __('iki alana aynı PIN’i yazın') }])
    await ctx.commands.dispatch(SetCashierPin, { id, pin })
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id })}?saved=1`)
  } catch (error) {
    const record = await ctx.queries.ask(GetCashier, { id })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
