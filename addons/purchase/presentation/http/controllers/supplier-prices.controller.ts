/** Satın alma · Ana veriler · Tedarikçi fiyatları: liste, kayıt ve silme ekranları. */
import { __ } from '@atlas/kernel'
import { gridPage, localDate, respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  CreateSupplierPrice,
  DeleteSupplierPrice,
  GetPurchaseLookups,
  GetSupplierPriceRecord,
  ListSupplierPrices,
  UpdateSupplierPrice,
  type SupplierPriceDto,
  type SupplierPriceInput,
} from '../../../contracts/index.ts'
import { dmy, flag, formFailure, str, trPrice, trQty, type FormFailure } from '../form-errors.ts'

const PREFIX = 'supplier-prices'
const KEYS = [
  'supplierId',
  'variantId',
  'supplierProductCode',
  'supplierProductName',
  'minQty',
  'unitPrice',
  'currencyCode',
  'leadDays',
  'validFrom',
  'validTo',
] as const
type Values = Record<(typeof KEYS)[number] | 'isPreferred', string>

export async function index(ctx: HttpRequestContext): Promise<HttpResponse> {
  const supplierId = typeof ctx.query.supplier === 'string' ? ctx.query.supplier : ''
  const [rows, canManage] = await Promise.all([
    ctx.queries.ask(ListSupplierPrices, supplierId ? { supplierId } : {}),
    ctx.can('purchase.supplier-price.manage'),
  ])
  const today = localDate(new Date())
  return respond.view('purchase::supplier-prices/index', {
    canManage,
    ...gridPage(
      ctx.query,
      rows.map((d) => ({
        id: d.id,
        supplier: d.supplierName,
        supplierCode: d.supplierCode,
        product: d.variantName,
        productCode: d.variantCode,
        supplierProductCode: d.supplierProductCode,
        minQty: trQty(d.minQty),
        price: `${trPrice(d.unitPrice)} ${d.currencyCode}`,
        leadDays: d.leadDays === null ? '' : String(d.leadDays),
        validity: d.validFrom || d.validTo ? `${dmy(d.validFrom) || '…'} – ${dmy(d.validTo) || '…'}` : '',
        expired: !!d.validTo && d.validTo < today,
        isPreferred: d.isPreferred,
      })),
      [
        { value: 'supplier', label: __('Tedarikçi') },
        { value: 'product', label: __('Ürün') },
        { value: 'productCode', label: __('Ürün kodu') },
      ]
    ),
    links: { create: ctx.url(`${PREFIX}.new`), show: (id: string) => ctx.url(`${PREFIX}.show`, { id }) },
  })
}

async function form(
  ctx: HttpRequestContext,
  record: SupplierPriceDto | undefined,
  values: Partial<Values>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [lookups, canManage] = await Promise.all([
    ctx.queries.ask(GetPurchaseLookups, {}),
    ctx.can('purchase.supplier-price.manage'),
  ])
  return respond.view(
    'purchase::supplier-prices/form',
    {
      record: record ?? null,
      title: record ? `${record.supplierName} · ${record.variantName}` : __('Yeni tedarikçi fiyatı'),
      values,
      editable: canManage,
      deletable: !!record && canManage,
      ...extra,
      options: {
        suppliers: lookups.suppliers.map((s) => ({ value: s.id, label: s.name, sublabel: s.code })),
        variants: lookups.variants.map((v) => ({ value: v.id, label: v.name, sublabel: v.code })),
        currencies: lookups.currencies.map((c) => ({ value: c, label: c })),
      },
      links: {
        index: ctx.url(`${PREFIX}.index`),
        action: record ? ctx.url(`${PREFIX}.update`, { id: record.id }) : ctx.url(`${PREFIX}.store`),
        remove: record ? ctx.url(`${PREFIX}.delete`, { id: record.id }) : '',
      },
    },
    status
  )
}

const valuesOf = (d: SupplierPriceDto): Values => ({
  supplierId: d.supplierId,
  variantId: d.variantId,
  supplierProductCode: d.supplierProductCode,
  supplierProductName: d.supplierProductName,
  minQty: d.minQty === '0' ? '' : d.minQty,
  unitPrice: d.unitPrice,
  currencyCode: d.currencyCode,
  leadDays: d.leadDays === null ? '' : String(d.leadDays),
  validFrom: d.validFrom,
  validTo: d.validTo,
  isPreferred: d.isPreferred ? 'true' : '',
})

const read = (ctx: HttpRequestContext): Values => ({
  ...(Object.fromEntries(KEYS.map((k) => [k, str(ctx.body[k])])) as Record<(typeof KEYS)[number], string>),
  isPreferred: flag(ctx.body.isPreferred) ? 'true' : '',
})

/** Boş alanlar gönderilmez; asıl doğrulama komutun validate adımındadır. */
const inputOf = (v: Values) => {
  const out: Record<string, unknown> = { supplierId: v.supplierId, variantId: v.variantId, unitPrice: v.unitPrice }
  for (const k of [
    'supplierProductCode',
    'supplierProductName',
    'minQty',
    'currencyCode',
    'validFrom',
    'validTo',
  ] as const)
    if (v[k]) out[k] = v[k]
  if (v.leadDays) out.leadDays = Number(v.leadDays)
  out.isPreferred = v.isPreferred === 'true'
  return out as unknown as SupplierPriceInput
}

export const create = (ctx: HttpRequestContext) =>
  form(ctx, undefined, { supplierId: typeof ctx.query.supplier === 'string' ? ctx.query.supplier : '' }, {})

export async function store(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v = read(ctx)
  try {
    const record = await ctx.commands.dispatch(CreateSupplierPrice, inputOf(v))
    return respond.redirect(`${ctx.url(`${PREFIX}.show`, { id: record.id })}?saved=1`)
  } catch (error) {
    return form(ctx, undefined, v, { failure: formFailure(error) }, 422)
  }
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetSupplierPriceRecord, { id: ctx.params.id! })
  return form(ctx, record, valuesOf(record), ctx.query.saved === '1' ? { saved: __('Kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const record = await ctx.queries.ask(GetSupplierPriceRecord, { id: ctx.params.id! })
  const v = read(ctx)
  try {
    await ctx.commands.dispatch(UpdateSupplierPrice, {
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
  const record = await ctx.queries.ask(GetSupplierPriceRecord, { id: ctx.params.id! })
  return respond.view('purchase::supplier-prices/delete', {
    record,
    title: `${record.supplierName} · ${record.variantName}`,
    links: {
      show: ctx.url(`${PREFIX}.show`, { id: record.id }),
      destroy: ctx.url(`${PREFIX}.destroy`, { id: record.id }),
    },
  })
}

export async function destroy(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    await ctx.commands.dispatch(DeleteSupplierPrice, { id: ctx.params.id! })
    return respond.redirect(ctx.url(`${PREFIX}.index`))
  } catch (error) {
    const record = await ctx.queries.ask(GetSupplierPriceRecord, { id: ctx.params.id! })
    return form(ctx, record, valuesOf(record), { failure: formFailure(error) }, 422)
  }
}
