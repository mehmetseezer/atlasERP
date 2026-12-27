/** Perakende satış · Mağazalar: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateStore,
  DeleteStore,
  GetStore,
  PageStores,
  UpdateStore,
  ListStoreLinkChoices,
  StorePanel,
  type StoreDto,
  type StoreInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'stores'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('pos.store.create'), ctx.can('pos.store.update'), ctx.can('pos.store.delete')])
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

const stockWarehouseOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListStoreLinkChoices, { source: 'stockWarehouse' }))
const productPricelistOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListStoreLinkChoices, { source: 'productPricelist' }))
const contactsPartnerOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListStoreLinkChoices, { source: 'contactsPartner' }))
const baseUserOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListStoreLinkChoices, { source: 'baseUser' }))

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], stockWarehouseChoices, productPricelistChoices, contactsPartnerChoices, baseUserChoices] = await Promise.all([
    can(ctx),
    stockWarehouseOptions(ctx),
    productPricelistOptions(ctx),
    contactsPartnerOptions(ctx),
    baseUserOptions(ctx),
  ])
  const fields = [
    { value: 'code', label: __('Kod') },
    { value: 'name', label: __('Ad') },
    { value: 'warehouseId', label: __('Depo'), options: stockWarehouseChoices },
    { value: 'pricelistId', label: __('Fiyat listesi'), options: productPricelistChoices },
    { value: 'customerId', label: __('Perakende müşteri carisi'), options: contactsPartnerChoices },
    { value: 'managerId', label: __('Mağaza müdürü'), options: baseUserChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageStores, { grid })
  return respond.view('pos::stores/index', {
    canCreate,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.code, d.name, optionLabel(stockWarehouseChoices, d.warehouseId), optionLabel(productPricelistChoices, d.pricelistId), optionLabel(contactsPartnerChoices, d.customerId), optionLabel(baseUserChoices, d.managerId)],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  code: string
  name: string
  warehouseId: string
  pricelistId: string
  customerId: string
  managerId: string
  technicalUserId: string
  address: string
  active: string
}

async function form(
  ctx: HttpRequestContext,
  record: StoreDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [stockWarehouseChoices, productPricelistChoices, contactsPartnerChoices, baseUserChoices] = await Promise.all([stockWarehouseOptions(ctx), productPricelistOptions(ctx), contactsPartnerOptions(ctx), baseUserOptions(ctx)])
  const panels = record ? await ctx.panels(StorePanel, { storeId: record.id }) : []
  return respond.view(
    'pos::stores/form',
    {
      record: record ?? null,
      title: record ? record.name : __('Yeni mağaza'),
      number: record ? record.code : '',
      values,
      options: {
        warehouseId: withCurrent(stockWarehouseChoices, values.warehouseId),
        pricelistId: withCurrent(productPricelistChoices, values.pricelistId),
        customerId: withCurrent(contactsPartnerChoices, values.customerId),
        managerId: withCurrent(baseUserChoices, values.managerId),
        technicalUserId: withCurrent(baseUserChoices, values.technicalUserId),
      },
      editable: record ? canUpdate : canCreate,
      deletable: !!record && canDelete,
      panels,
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

const valuesOf = (d: StoreDto): Values => ({
  code: d.code,
  name: d.name,
  warehouseId: d.warehouseId ?? '',
  pricelistId: d.pricelistId ?? '',
  customerId: d.customerId ?? '',
  managerId: d.managerId ?? '',
  technicalUserId: d.technicalUserId ?? '',
  address: d.address,
  active: d.active ? 'true' : '',
})

const read = (ctx: HttpRequestContext): Values => ({
  code: str(ctx.body.code),
  name: str(ctx.body.name),
  warehouseId: str(ctx.body.warehouseId),
  pricelistId: str(ctx.body.pricelistId),
  customerId: str(ctx.body.customerId),
  managerId: str(ctx.body.managerId),
  technicalUserId: str(ctx.body.technicalUserId),
  address: str(ctx.body.address),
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
    ...(v.warehouseId ? { warehouseId: v.warehouseId } : {}),
    ...(v.pricelistId ? { pricelistId: v.pricelistId } : {}),
    ...(v.customerId ? { customerId: v.customerId } : {}),
    ...(v.managerId ? { managerId: v.managerId } : {}),
    ...(v.technicalUserId ? { technicalUserId: v.technicalUserId } : {}),
    address: v.address,
    active: v.active === 'true',
  }) as StoreInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  active: 'true',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateStore, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetStore, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetStore, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateStore, {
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
  const record = await ctx.queries.ask(GetStore, { id: ctx.params.id! })
  return respond.view('pos::stores/delete', {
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
    await ctx.commands.dispatch(DeleteStore, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetStore, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
