/** Perakende satış · Perakende ayarları ekranı (üreten: atlas make:settings). */
import { __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  GetPosSettings,
  UpdatePosSettings,
  PosSettingsStockTimingOptions,
  type PosSettingsStockTiming,
  type PosSettingsDto,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

interface Values {
  stockTiming: string
  allowNegativeStock: string
  discountLimit: string
  differenceLimit: string
  returnWithoutReceipt: string
  offlineHours: string
  postInvoice: string
}

const valuesOf = (s: PosSettingsDto): Values => ({
  stockTiming: s.stockTiming ?? '',
  allowNegativeStock: s.allowNegativeStock ? 'true' : '',
  discountLimit: s.discountLimit ?? '',
  differenceLimit: s.differenceLimit ?? '',
  returnWithoutReceipt: s.returnWithoutReceipt ? 'true' : '',
  offlineHours: s.offlineHours === null ? '' : String(s.offlineHours),
  postInvoice: s.postInvoice ? 'true' : '',
})

async function page(
  ctx: HttpRequestContext,
  extra: { failure?: FormFailure; saved?: string; values?: Values; version?: number },
  status?: number
): Promise<HttpResponse> {
  const settings = await ctx.queries.ask(GetPosSettings, {})
  return respond.view(
    'pos::settings',
    {
      values: valuesOf(settings),
      version: settings.version,
      editable: true,
      options: { stockTiming: PosSettingsStockTimingOptions, },
      links: { action: ctx.url('settings.update') },
      ...extra,
    },
    status
  )
}

export const show = (ctx: HttpRequestContext) => page(ctx, ctx.query.saved === '1' ? { saved: __('Ayarlar kaydedildi.') } : {})

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v: Values = {
    stockTiming: str(ctx.body.stockTiming).trim(),
    allowNegativeStock: flag(ctx.body.allowNegativeStock) ? 'true' : '',
    discountLimit: str(ctx.body.discountLimit).trim(),
    differenceLimit: str(ctx.body.differenceLimit).trim(),
    returnWithoutReceipt: flag(ctx.body.returnWithoutReceipt) ? 'true' : '',
    offlineHours: str(ctx.body.offlineHours).trim(),
    postInvoice: flag(ctx.body.postInvoice) ? 'true' : '',
  }
  const version = Number(ctx.body.version)
  try {
    await ctx.commands.dispatch(UpdatePosSettings, {
      ...(v.stockTiming ? { stockTiming: v.stockTiming as PosSettingsStockTiming } : {}),
      allowNegativeStock: v.allowNegativeStock === 'true',
      ...(v.discountLimit ? { discountLimit: v.discountLimit } : {}),
      ...(v.differenceLimit ? { differenceLimit: v.differenceLimit } : {}),
      returnWithoutReceipt: v.returnWithoutReceipt === 'true',
      ...(v.offlineHours ? { offlineHours: Number(v.offlineHours) } : {}),
      postInvoice: v.postInvoice === 'true',
      version,
    })
    return respond.redirect(`${ctx.url('settings.show')}?saved=1`)
  } catch (error) {
    // Formun okuduğu sürüm korunur; başkasının değişikliği yeniden gönderimde ezilmez.
    return page(ctx, { values: v, version, failure: formFailure(error) }, 422)
  }
}
