/** Kalite · Kalite ayarları ekranı (üreten: atlas make:settings). */
import { __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  GetQualitySettings,
  UpdateQualitySettings,
  QualitySettingsDefaultSamplingOptions,
  type QualitySettingsDefaultSampling,
  type QualitySettingsDto,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

interface Values {
  criticalRejectsAll: string
  defaultSampling: string
  blockShipment: string
  verifyDays: string
}

const valuesOf = (s: QualitySettingsDto): Values => ({
  criticalRejectsAll: s.criticalRejectsAll ? 'true' : '',
  defaultSampling: s.defaultSampling ?? '',
  blockShipment: s.blockShipment ? 'true' : '',
  verifyDays: s.verifyDays === null ? '' : String(s.verifyDays),
})

async function page(
  ctx: HttpRequestContext,
  extra: { failure?: FormFailure; saved?: string; values?: Values; version?: number },
  status?: number
): Promise<HttpResponse> {
  const settings = await ctx.queries.ask(GetQualitySettings, {})
  return respond.view(
    'quality::settings',
    {
      values: valuesOf(settings),
      version: settings.version,
      editable: true,
      options: { defaultSampling: QualitySettingsDefaultSamplingOptions, },
      links: { action: ctx.url('settings.update') },
      ...extra,
    },
    status
  )
}

export const show = (ctx: HttpRequestContext) => page(ctx, ctx.query.saved === '1' ? { saved: __('Ayarlar kaydedildi.') } : {})

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v: Values = {
    criticalRejectsAll: flag(ctx.body.criticalRejectsAll) ? 'true' : '',
    defaultSampling: str(ctx.body.defaultSampling).trim(),
    blockShipment: flag(ctx.body.blockShipment) ? 'true' : '',
    verifyDays: str(ctx.body.verifyDays).trim(),
  }
  const version = Number(ctx.body.version)
  try {
    await ctx.commands.dispatch(UpdateQualitySettings, {
      criticalRejectsAll: v.criticalRejectsAll === 'true',
      ...(v.defaultSampling ? { defaultSampling: v.defaultSampling as QualitySettingsDefaultSampling } : {}),
      blockShipment: v.blockShipment === 'true',
      ...(v.verifyDays ? { verifyDays: Number(v.verifyDays) } : {}),
      version,
    })
    return respond.redirect(`${ctx.url('settings.show')}?saved=1`)
  } catch (error) {
    // Formun okuduğu sürüm korunur; başkasının değişikliği yeniden gönderimde ezilmez.
    return page(ctx, { values: v, version, failure: formFailure(error) }, 422)
  }
}
