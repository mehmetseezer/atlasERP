/** Bakım · Bakım ayarları ekranı (üreten: atlas make:settings). */
import { __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  GetMaintenanceSettings,
  UpdateMaintenanceSettings,
  MaintenanceSettingsDueBasisOptions,
  type MaintenanceSettingsDueBasis,
  type MaintenanceSettingsDto,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

interface Values {
  leadDays: string
  dueBasis: string
  verifyStep: string
  hourlyCost: string
}

const valuesOf = (s: MaintenanceSettingsDto): Values => ({
  leadDays: s.leadDays === null ? '' : String(s.leadDays),
  dueBasis: s.dueBasis ?? '',
  verifyStep: s.verifyStep ? 'true' : '',
  hourlyCost: s.hourlyCost ?? '',
})

async function page(
  ctx: HttpRequestContext,
  extra: { failure?: FormFailure; saved?: string; values?: Values; version?: number },
  status?: number
): Promise<HttpResponse> {
  const settings = await ctx.queries.ask(GetMaintenanceSettings, {})
  return respond.view(
    'maintenance::settings',
    {
      values: valuesOf(settings),
      version: settings.version,
      editable: true,
      options: { dueBasis: MaintenanceSettingsDueBasisOptions, },
      links: { action: ctx.url('settings.update') },
      ...extra,
    },
    status
  )
}

export const show = (ctx: HttpRequestContext) => page(ctx, ctx.query.saved === '1' ? { saved: __('Ayarlar kaydedildi.') } : {})

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v: Values = {
    leadDays: str(ctx.body.leadDays).trim(),
    dueBasis: str(ctx.body.dueBasis).trim(),
    verifyStep: flag(ctx.body.verifyStep) ? 'true' : '',
    hourlyCost: str(ctx.body.hourlyCost).trim(),
  }
  const version = Number(ctx.body.version)
  try {
    await ctx.commands.dispatch(UpdateMaintenanceSettings, {
      ...(v.leadDays ? { leadDays: Number(v.leadDays) } : {}),
      ...(v.dueBasis ? { dueBasis: v.dueBasis as MaintenanceSettingsDueBasis } : {}),
      verifyStep: v.verifyStep === 'true',
      ...(v.hourlyCost ? { hourlyCost: v.hourlyCost } : {}),
      version,
    })
    return respond.redirect(`${ctx.url('settings.show')}?saved=1`)
  } catch (error) {
    // Formun okuduğu sürüm korunur; başkasının değişikliği yeniden gönderimde ezilmez.
    return page(ctx, { values: v, version, failure: formFailure(error) }, 422)
  }
}
