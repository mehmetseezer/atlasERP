/** Müşteri ilişkileri · CRM ayarları ekranı (üreten: atlas make:settings). */
import { __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  GetCrmSettings,
  UpdateCrmSettings,
  type CrmSettingsDto,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

interface Values {
  hotLeadScore: string
  silentDays: string
  leadResponseDays: string
  nextStepRule: string
}

const valuesOf = (s: CrmSettingsDto): Values => ({
  hotLeadScore: s.hotLeadScore === null ? '' : String(s.hotLeadScore),
  silentDays: s.silentDays === null ? '' : String(s.silentDays),
  leadResponseDays: s.leadResponseDays === null ? '' : String(s.leadResponseDays),
  nextStepRule: s.nextStepRule ? 'true' : '',
})

async function page(
  ctx: HttpRequestContext,
  extra: { failure?: FormFailure; saved?: string; values?: Values; version?: number },
  status?: number
): Promise<HttpResponse> {
  const settings = await ctx.queries.ask(GetCrmSettings, {})
  return respond.view(
    'crm::settings',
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
    hotLeadScore: str(ctx.body.hotLeadScore).trim(),
    silentDays: str(ctx.body.silentDays).trim(),
    leadResponseDays: str(ctx.body.leadResponseDays).trim(),
    nextStepRule: flag(ctx.body.nextStepRule) ? 'true' : '',
  }
  const version = Number(ctx.body.version)
  try {
    await ctx.commands.dispatch(UpdateCrmSettings, {
      ...(v.hotLeadScore ? { hotLeadScore: Number(v.hotLeadScore) } : {}),
      ...(v.silentDays ? { silentDays: Number(v.silentDays) } : {}),
      ...(v.leadResponseDays ? { leadResponseDays: Number(v.leadResponseDays) } : {}),
      nextStepRule: v.nextStepRule === 'true',
      version,
    })
    return respond.redirect(`${ctx.url('settings.show')}?saved=1`)
  } catch (error) {
    // Formun okuduğu sürüm korunur; başkasının değişikliği yeniden gönderimde ezilmez.
    return page(ctx, { values: v, version, failure: formFailure(error) }, 422)
  }
}
