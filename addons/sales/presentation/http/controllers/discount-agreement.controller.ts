/** Satış ve pazarlama · İskonto anlaşmaları: liste, kayıt ve silme ekranları (üreten: atlas make:entity). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { pageGrid, pageRequest, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateDiscountAgreement,
  DeleteDiscountAgreement,
  GetDiscountAgreement,
  PageDiscountAgreements,
  UpdateDiscountAgreement,
  DiscountAgreementCustomerScopeOptions,
  DiscountAgreementProductScopeOptions,
  ListDiscountAgreementLinkChoices,
  type DiscountAgreementDto,
  type DiscountAgreementInput,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const PREFIX = 'discount-agreements'
const can = (ctx: HttpRequestContext) =>
  Promise.all([ctx.can('sales.discount-agreement.create'), ctx.can('sales.discount-agreement.update'), ctx.can('sales.discount-agreement.delete')])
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

const contactsPartnerGroupOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListDiscountAgreementLinkChoices, { source: 'contactsPartnerGroup' }))
const contactsPartnerOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListDiscountAgreementLinkChoices, { source: 'contactsPartner' }))
const productCategoryOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListDiscountAgreementLinkChoices, { source: 'productCategory' }))
const productVariantOptions = (ctx: HttpRequestContext): Promise<Option[]> =>
  readable(() => ctx.queries.ask(ListDiscountAgreementLinkChoices, { source: 'productVariant' }))
/** Listenin rapor ve dışa aktarma düğmeleri, izne göre */
async function outputs(ctx: HttpRequestContext) {
  const [canExport] = await Promise.all([ctx.can('sales.discount-agreement.export')])
  return [
    ...(canExport
      ? [{ text: __('Dışa aktar'), icon: 'ti ti-download', href: ctx.url(`${PREFIX}.export`), attributes: { 'data-turbo': 'false', 'download': '' } }]
      : []),
  ]
}


export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const [[canCreate], reports, contactsPartnerGroupChoices, contactsPartnerChoices] = await Promise.all([
    can(ctx),
    outputs(ctx),
    contactsPartnerGroupOptions(ctx),
    contactsPartnerOptions(ctx),
  ])
  const fields = [
    { value: 'code', label: __('Kod') },
    { value: 'name', label: __('Ad') },
    { value: 'partnerGroupId', label: __('Müşteri grubu'), options: contactsPartnerGroupChoices },
    { value: 'customerId', label: __('Müşteri'), options: contactsPartnerChoices },
  ]
  const grid = pageRequest(ctx.query, fields)
  const page = await ctx.queries.ask(PageDiscountAgreements, { grid })
  return respond.view('sales::discount-agreements/index', {
    canCreate,
    reports,
    ...pageGrid(grid, page, fields, (d) => ({
      id: d.id,
      cells: [d.code, d.name, optionLabel(DiscountAgreementCustomerScopeOptions, d.customerScope), optionLabel(contactsPartnerGroupChoices, d.partnerGroupId), optionLabel(contactsPartnerChoices, d.customerId), optionLabel(DiscountAgreementProductScopeOptions, d.productScope)],
    })),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

interface Values {
  code: string
  name: string
  customerScope: string
  partnerGroupId: string
  customerId: string
  productScope: string
  categoryId: string
  variantId: string
  percent: string
  minQty: string
  minAmount: string
  validFrom: string
  validTo: string
  stackable: string
  active: string
  notes: string
}

async function form(
  ctx: HttpRequestContext,
  record: DiscountAgreementDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [canCreate, canUpdate, canDelete] = await can(ctx)
  const [contactsPartnerGroupChoices, contactsPartnerChoices, productCategoryChoices, productVariantChoices] = await Promise.all([contactsPartnerGroupOptions(ctx), contactsPartnerOptions(ctx), productCategoryOptions(ctx), productVariantOptions(ctx)])
  return respond.view(
    'sales::discount-agreements/form',
    {
      record: record ?? null,
      title: record ? record.name : __('Yeni iskonto anlaşması'),
      number: record ? record.code : '',
      values,
      options: {
        customerScope: DiscountAgreementCustomerScopeOptions,
        partnerGroupId: withCurrent(contactsPartnerGroupChoices, values.partnerGroupId),
        customerId: withCurrent(contactsPartnerChoices, values.customerId),
        productScope: DiscountAgreementProductScopeOptions,
        categoryId: withCurrent(productCategoryChoices, values.categoryId),
        variantId: withCurrent(productVariantChoices, values.variantId),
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

const valuesOf = (d: DiscountAgreementDto): Values => ({
  code: d.code,
  name: d.name,
  customerScope: d.customerScope ?? '',
  partnerGroupId: d.partnerGroupId ?? '',
  customerId: d.customerId ?? '',
  productScope: d.productScope ?? '',
  categoryId: d.categoryId ?? '',
  variantId: d.variantId ?? '',
  percent: d.percent ?? '',
  minQty: d.minQty ?? '',
  minAmount: d.minAmount ?? '',
  validFrom: d.validFrom ?? '',
  validTo: d.validTo ?? '',
  stackable: d.stackable ? 'true' : '',
  active: d.active ? 'true' : '',
  notes: d.notes,
})

const read = (ctx: HttpRequestContext): Values => ({
  code: str(ctx.body.code),
  name: str(ctx.body.name),
  customerScope: str(ctx.body.customerScope),
  partnerGroupId: str(ctx.body.partnerGroupId),
  customerId: str(ctx.body.customerId),
  productScope: str(ctx.body.productScope),
  categoryId: str(ctx.body.categoryId),
  variantId: str(ctx.body.variantId),
  percent: str(ctx.body.percent),
  minQty: str(ctx.body.minQty),
  minAmount: str(ctx.body.minAmount),
  validFrom: str(ctx.body.validFrom),
  validTo: str(ctx.body.validTo),
  stackable: flag(ctx.body.stackable) ? 'true' : '',
  active: flag(ctx.body.active) ? 'true' : '',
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
    ...(v.customerScope ? { customerScope: v.customerScope } : {}),
    ...(v.partnerGroupId ? { partnerGroupId: v.partnerGroupId } : {}),
    ...(v.customerId ? { customerId: v.customerId } : {}),
    ...(v.productScope ? { productScope: v.productScope } : {}),
    ...(v.categoryId ? { categoryId: v.categoryId } : {}),
    ...(v.variantId ? { variantId: v.variantId } : {}),
    ...(v.percent ? { percent: v.percent } : {}),
    ...(v.minQty ? { minQty: v.minQty } : {}),
    ...(v.minAmount ? { minAmount: v.minAmount } : {}),
    ...(v.validFrom ? { validFrom: v.validFrom } : {}),
    ...(v.validTo ? { validTo: v.validTo } : {}),
    stackable: v.stackable === 'true',
    active: v.active === 'true',
    notes: v.notes,
  }) as DiscountAgreementInput

/** Yeni kayıt formunda dolu gelen değerler */
const defaults = (): Partial<Values> => ({
  customerScope: 'all',
  productScope: 'all',
  active: 'true',
})

export const create = (ctx: HttpRequestContext) => form(ctx, undefined, defaults(), {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateDiscountAgreement, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetDiscountAgreement, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetDiscountAgreement, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateDiscountAgreement, {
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
  const record = await ctx.queries.ask(GetDiscountAgreement, { id: ctx.params.id! })
  return respond.view('sales::discount-agreements/delete', {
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
    await ctx.commands.dispatch(DeleteDiscountAgreement, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetDiscountAgreement, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
