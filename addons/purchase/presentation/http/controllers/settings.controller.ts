/** Satın alma · Kurulum · Satın alma parametreleri ve toleranslar (Modül Kitapçığı 15.10). */
import { __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetPurchaseSettings, UpdatePurchaseSettings, type PurchaseSettingsDto } from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

async function page(
  ctx: HttpRequestContext,
  values: Record<string, unknown>,
  extra: { failure?: FormFailure; saved?: string },
  status?: number
) {
  const settings = await ctx.queries.ask(GetPurchaseSettings, {})
  return respond.view(
    'purchase::settings',
    {
      settings,
      values,
      ...extra,
      policyOptions: [
        { value: 'received', label: __('Kabul edilen miktar') },
        { value: 'ordered', label: __('Sipariş miktarı (hizmet)') },
      ],
      reorderOptions: [
        { value: 'requisition', label: __('Satın alma talebi') },
        { value: 'order', label: __('Taslak satın alma siparişi') },
      ],
      links: { action: ctx.url('settings.update') },
    },
    status
  )
}

const valuesOf = (s: PurchaseSettingsDto): Record<string, unknown> => ({ ...s })

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  const s = await ctx.queries.ask(GetPurchaseSettings, {})
  return page(ctx, valuesOf(s), ctx.query.saved === '1' ? { saved: __('Ayarlar kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const b = ctx.body
  const values = {
    receiptOnConfirm: flag(b.receiptOnConfirm),
    receiptTolerance: str(b.receiptTolerance),
    priceTolerancePercent: str(b.priceTolerancePercent),
    priceToleranceAmount: str(b.priceToleranceAmount),
    defaultBillPolicy: str(b.defaultBillPolicy),
    reorderTarget: str(b.reorderTarget),
    rfqMinSuppliers: str(b.rfqMinSuppliers),
    rfqThreshold: str(b.rfqThreshold),
    requireAwardReason: flag(b.requireAwardReason),
    ackDays: str(b.ackDays),
  }
  try {
    await ctx.commands.dispatch(UpdatePurchaseSettings, {
      ...values,
      rfqMinSuppliers: Number(values.rfqMinSuppliers) || 1,
      ...('ackDays' in b ? { ackDays: values.ackDays.trim() === '' ? 0 : Number(values.ackDays) } : { ackDays: undefined }),
      version: Number(b.version) || 0,
    } as never)
    return respond.redirect(`${ctx.url('settings.show')}?saved=1`)
  } catch (error) {
    return page(ctx, values, { failure: formFailure(error) }, 422)
  }
}
