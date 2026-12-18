/** Ana veriler ve kurulum: müşteri ticari ayarları, kayıp nedenleri, satış ayarları. */
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  GetSalesLookups,
  GetSalesSettings,
  ListCustomerTerms,
  ListLostReasons,
  SaveCustomerTerms,
  SaveLostReason,
  UpdateSalesSettings,
  type InvoicePolicyDto,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'
import { trQty } from './documents.controller.ts'

const POLICY: Record<string, string> = { ordered: 'Sipariş miktarı', delivered: 'Sevk edilen miktar' }

// --- Müşteri ticari ayarları -----------------------------------------------------------------

async function termsPage(
  ctx: HttpRequestContext,
  extra: { values?: Record<string, string>; failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const [terms, lookups, canManage] = await Promise.all([
    ctx.queries.ask(ListCustomerTerms, {}),
    ctx.queries.ask(GetSalesLookups, {}),
    ctx.can('sales.discount-agreement.manage'),
  ])
  const customer = new Map(lookups.customers.map((c) => [c.id, c]))
  const pricelist = new Map(lookups.pricelists.map((p) => [p.id, p.name]))
  const edit =
    typeof ctx.query.customer === 'string' ? terms.find((t) => t.customerId === ctx.query.customer) : undefined
  return respond.view(
    'sales::terms/index',
    {
      rows: terms.map((t) => ({
        ...t,
        customerCode: customer.get(t.customerId)?.code ?? '',
        customerName: customer.get(t.customerId)?.name ?? t.customerId,
        pricelistName: t.pricelistId ? (pricelist.get(t.pricelistId) ?? '–') : 'Belgedeki liste',
        discountText: t.maxDiscount ? `%${trQty(t.maxDiscount)}` : '–',
        policyText: t.invoicePolicy ? POLICY[t.invoicePolicy] : 'Satış ayarındaki',
        editUrl: `${ctx.url('terms.index')}?customer=${t.customerId}#terms-form`,
      })),
      values: extra.values ?? {
        customerId: edit?.customerId ?? '',
        pricelistId: edit?.pricelistId ?? '',
        maxDiscount: edit?.maxDiscount ?? '',
        invoicePolicy: edit?.invoicePolicy ?? '',
        notes: edit?.notes ?? '',
      },
      failure: extra.failure,
      saved: extra.saved,
      canManage,
      customerOptions: lookups.customers.map((c) => ({ value: c.id, label: c.name, sublabel: c.code })),
      pricelistOptions: lookups.pricelists.map((p) => ({ value: p.id, label: p.name, sublabel: p.currencyCode })),
      policyOptions: Object.entries(POLICY).map(([value, label]) => ({ value, label })),
      links: { action: ctx.url('terms.store') },
    },
    status
  )
}

export const termsIndex = (ctx: HttpRequestContext) =>
  termsPage(ctx, ctx.query.saved === '1' ? { saved: 'Müşteri ticari ayarı kaydedildi.' } : {})

export async function termsStore(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values = {
    customerId: str(ctx.body.customerId),
    pricelistId: str(ctx.body.pricelistId),
    maxDiscount: str(ctx.body.maxDiscount),
    invoicePolicy: str(ctx.body.invoicePolicy),
    notes: str(ctx.body.notes),
  }
  try {
    await ctx.commands.dispatch(SaveCustomerTerms, {
      customerId: values.customerId,
      ...(values.pricelistId ? { pricelistId: values.pricelistId } : {}),
      ...(values.maxDiscount ? { maxDiscount: values.maxDiscount } : {}),
      ...(values.invoicePolicy ? { invoicePolicy: values.invoicePolicy as InvoicePolicyDto } : {}),
      ...(values.notes ? { notes: values.notes } : {}),
    })
    return respond.redirect(`${ctx.url('terms.index')}?saved=1`)
  } catch (error) {
    return termsPage(ctx, { values, failure: formFailure(error) }, 422)
  }
}

// --- Kayıp nedenleri -------------------------------------------------------------------------

async function reasonsPage(
  ctx: HttpRequestContext,
  extra: { values?: Record<string, string>; failure?: FormFailure; saved?: string; editId?: string },
  status?: number
): Promise<HttpResponse> {
  const reasons = await ctx.queries.ask(ListLostReasons, { includeInactive: true })
  const editId = extra.editId ?? (typeof ctx.query.edit === 'string' ? ctx.query.edit : '')
  const edit = reasons.find((r) => r.id === editId)
  return respond.view(
    'sales::lost-reasons/index',
    {
      reasons: reasons.map((r) => ({ ...r, editUrl: `${ctx.url('lost-reasons.index')}?edit=${r.id}#reason-form` })),
      edit: edit ?? null,
      values: extra.values ?? {
        code: edit?.code ?? '',
        name: edit?.name ?? '',
        isActive: edit ? String(edit.isActive) : 'true',
      },
      failure: extra.failure,
      saved: extra.saved,
      links: {
        action: edit ? ctx.url('lost-reasons.update', { id: edit.id }) : ctx.url('lost-reasons.store'),
        cancel: ctx.url('lost-reasons.index'),
      },
    },
    status
  )
}

export const reasonsIndex = (ctx: HttpRequestContext) =>
  reasonsPage(ctx, ctx.query.saved === '1' ? { saved: 'Kayıp nedeni kaydedildi.' } : {})

export async function reasonsSave(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values = {
    code: str(ctx.body.code).toUpperCase(),
    name: str(ctx.body.name),
    isActive: String(flag(ctx.body.isActive)),
  }
  const id = ctx.params.id
  try {
    await ctx.commands.dispatch(SaveLostReason, {
      ...(id ? { id, version: Number(ctx.body.version) } : {}),
      code: values.code,
      name: values.name,
      isActive: values.isActive === 'true',
    })
    return respond.redirect(`${ctx.url('lost-reasons.index')}?saved=1`)
  } catch (error) {
    return reasonsPage(ctx, { values, failure: formFailure(error), ...(id ? { editId: id } : {}) }, 422)
  }
}

// --- Satış ayarları --------------------------------------------------------------------------

async function settingsPage(
  ctx: HttpRequestContext,
  extra: { values?: Record<string, unknown>; failure?: FormFailure; saved?: string },
  status?: number
): Promise<HttpResponse> {
  const settings = await ctx.queries.ask(GetSalesSettings, {})
  return respond.view(
    'sales::settings',
    {
      settings,
      values: extra.values ?? { ...settings },
      failure: extra.failure,
      saved: extra.saved,
      policyOptions: Object.entries(POLICY).map(([value, label]) => ({ value, label })),
      levelOptions: [
        { value: '1', label: 'Tek iskonto' },
        { value: '2', label: 'İki zincir iskonto' },
        { value: '3', label: 'Üç zincir iskonto' },
      ],
      creditOptions: [
        { value: 'off', label: 'Kapalı' },
        { value: 'warn', label: 'Uyar' },
        { value: 'block', label: 'Blokeye al' },
      ],
      links: { action: ctx.url('settings.update') },
    },
    status
  )
}

export const settingsShow = (ctx: HttpRequestContext) =>
  settingsPage(ctx, ctx.query.saved === '1' ? { saved: 'Satış ayarları kaydedildi.' } : {})

export async function settingsUpdate(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values = {
    quotationValidityDays: str(ctx.body.quotationValidityDays),
    defaultInvoicePolicy: str(ctx.body.defaultInvoicePolicy),
    discountLevels: str(ctx.body.discountLevels),
    creditCheck: str(ctx.body.creditCheck),
    deliveryTolerance: str(ctx.body.deliveryTolerance),
    showMargin: flag(ctx.body.showMargin),
    deliverWithoutStock: flag(ctx.body.deliverWithoutStock),
  }
  try {
    await ctx.commands.dispatch(UpdateSalesSettings, {
      version: Number(ctx.body.version),
      quotationValidityDays: Number(values.quotationValidityDays),
      defaultInvoicePolicy: values.defaultInvoicePolicy as InvoicePolicyDto,
      discountLevels: Number(values.discountLevels) as 1 | 2 | 3,
      creditCheck: values.creditCheck as 'off' | 'warn' | 'block',
      deliveryTolerance: values.deliveryTolerance || '0',
      showMargin: values.showMargin,
      deliverWithoutStock: values.deliverWithoutStock,
    })
    return respond.redirect(`${ctx.url('settings.show')}?saved=1`)
  } catch (error) {
    return settingsPage(ctx, { values, failure: formFailure(error) }, 422)
  }
}
