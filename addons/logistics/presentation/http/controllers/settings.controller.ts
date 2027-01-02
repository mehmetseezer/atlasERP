/** Nakliye · Nakliye ayarları ekranı (üreten: atlas make:settings). */
import { __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  GetLogisticsSettings,
  UpdateLogisticsSettings,
  type LogisticsSettingsDto,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

interface Values {
  blockExpired: string
  vatRate: string
  withholdingCode: string
  withholdSale: string
  withholdPurchase: string
  mapKey: string
  storagePrice: string
  storageFreeDays: string
  requirePod: string
  instructionTerms: string
}

const valuesOf = (s: LogisticsSettingsDto): Values => ({
  blockExpired: s.blockExpired ? 'true' : '',
  vatRate: s.vatRate === null ? '' : String(s.vatRate),
  withholdingCode: s.withholdingCode,
  withholdSale: s.withholdSale ? 'true' : '',
  withholdPurchase: s.withholdPurchase ? 'true' : '',
  mapKey: s.mapKey,
  storagePrice: Number(s.storagePrice) ? s.storagePrice : '',
  storageFreeDays: String(s.storageFreeDays),
  requirePod: s.requirePod ? 'true' : '',
  instructionTerms: s.instructionTerms,
})

async function page(
  ctx: HttpRequestContext,
  extra: { failure?: FormFailure; saved?: string; values?: Values; version?: number },
  status?: number
): Promise<HttpResponse> {
  const settings = await ctx.queries.ask(GetLogisticsSettings, {})
  return respond.view(
    'logistics::settings',
    {
      values: valuesOf(settings),
      version: settings.version,
      editable: true,
      options: { },
      links: { action: ctx.url('settings.update') },
      ...extra,
    },
    status
  )
}

export const show = (ctx: HttpRequestContext) => page(ctx, ctx.query.saved === '1' ? { saved: __('Ayarlar kaydedildi.') } : {})

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v: Values = {
    blockExpired: flag(ctx.body.blockExpired) ? 'true' : '',
    vatRate: str(ctx.body.vatRate).trim(),
    withholdingCode: str(ctx.body.withholdingCode).trim(),
    withholdSale: flag(ctx.body.withholdSale) ? 'true' : '',
    withholdPurchase: flag(ctx.body.withholdPurchase) ? 'true' : '',
    mapKey: str(ctx.body.mapKey).trim(),
    storagePrice: str(ctx.body.storagePrice).trim(),
    storageFreeDays: str(ctx.body.storageFreeDays).trim(),
    requirePod: flag(ctx.body.requirePod) ? 'true' : '',
    instructionTerms: str(ctx.body.instructionTerms).trim(),
  }
  const version = Number(ctx.body.version)
  try {
    await ctx.commands.dispatch(UpdateLogisticsSettings, {
      blockExpired: v.blockExpired === 'true',
      ...(v.vatRate ? { vatRate: Number(v.vatRate) } : {}),
      withholdingCode: v.withholdingCode,
      withholdSale: v.withholdSale === 'true',
      withholdPurchase: v.withholdPurchase === 'true',
      mapKey: v.mapKey,
      requirePod: v.requirePod === 'true',
      instructionTerms: v.instructionTerms,
      storagePrice: v.storagePrice,
      ...(v.storageFreeDays ? { storageFreeDays: Number(v.storageFreeDays) } : {}),
      version,
    })
    return respond.redirect(`${ctx.url('settings.show')}?saved=1`)
  } catch (error) {
    // Formun okuduğu sürüm korunur; başkasının değişikliği yeniden gönderimde ezilmez.
    return page(ctx, { values: v, version, failure: formFailure(error) }, 422)
  }
}
