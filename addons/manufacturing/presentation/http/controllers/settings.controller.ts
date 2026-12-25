/** Üretim · Üretim ayarları ekranı (üreten: atlas make:settings). */
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  GetManufacturingSettings,
  UpdateManufacturingSettings,
  ManufacturingSettingsConsumptionOptions,
  type ManufacturingSettingsConsumption,
  ManufacturingSettingsMakeToOrderOptions,
  type ManufacturingSettingsMakeToOrder,
  type ManufacturingSettingsDto,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

interface Values {
  consumption: string
  enforceSequence: string
  overTolerance: string
  overheadRate: string
  makeToOrder: string
}

const valuesOf = (s: ManufacturingSettingsDto): Values => ({
  consumption: s.consumption ?? '',
  enforceSequence: s.enforceSequence ? 'true' : '',
  overTolerance: s.overTolerance ?? '',
  overheadRate: s.overheadRate ?? '',
  makeToOrder: s.makeToOrder ?? '',
})

async function page(
  ctx: HttpRequestContext,
  extra: { failure?: FormFailure; saved?: string; values?: Values; version?: number },
  status?: number
): Promise<HttpResponse> {
  const settings = await ctx.queries.ask(GetManufacturingSettings, {})
  return respond.view(
    'manufacturing::settings',
    {
      values: valuesOf(settings),
      version: settings.version,
      editable: true,
      options: { consumption: ManufacturingSettingsConsumptionOptions, makeToOrder: ManufacturingSettingsMakeToOrderOptions, },
      links: { action: ctx.url('settings.update') },
      ...extra,
    },
    status
  )
}

export const show = (ctx: HttpRequestContext) => page(ctx, ctx.query.saved === '1' ? { saved: 'Ayarlar kaydedildi.' } : {})

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v: Values = {
    consumption: str(ctx.body.consumption).trim(),
    enforceSequence: flag(ctx.body.enforceSequence) ? 'true' : '',
    overTolerance: str(ctx.body.overTolerance).trim(),
    overheadRate: str(ctx.body.overheadRate).trim(),
    makeToOrder: str(ctx.body.makeToOrder).trim(),
  }
  const version = Number(ctx.body.version)
  try {
    await ctx.commands.dispatch(UpdateManufacturingSettings, {
      ...(v.consumption ? { consumption: v.consumption as ManufacturingSettingsConsumption } : {}),
      enforceSequence: v.enforceSequence === 'true',
      ...(v.overTolerance ? { overTolerance: v.overTolerance } : {}),
      ...(v.overheadRate ? { overheadRate: v.overheadRate } : {}),
      ...(v.makeToOrder ? { makeToOrder: v.makeToOrder as ManufacturingSettingsMakeToOrder } : {}),
      version,
    })
    return respond.redirect(`${ctx.url('settings.show')}?saved=1`)
  } catch (error) {
    // Formun okuduğu sürüm korunur; başkasının değişikliği yeniden gönderimde ezilmez.
    return page(ctx, { values: v, version, failure: formFailure(error) }, 422)
  }
}
