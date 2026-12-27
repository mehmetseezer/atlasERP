/** Destek · Destek ayarları ekranı (üreten: atlas make:settings). */
import { __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  GetHelpdeskSettings,
  UpdateHelpdeskSettings,
  HelpdeskSettingsDefaultPriorityOptions,
  type HelpdeskSettingsDefaultPriority,
  type HelpdeskSettingsDto,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

interface Values {
  defaultPriority: string
  reopenDays: string
  autoCloseDays: string
  notifyResolved: string
  sendSurvey: string
}

const valuesOf = (s: HelpdeskSettingsDto): Values => ({
  defaultPriority: s.defaultPriority ?? '',
  reopenDays: s.reopenDays === null ? '' : String(s.reopenDays),
  autoCloseDays: s.autoCloseDays === null ? '' : String(s.autoCloseDays),
  notifyResolved: s.notifyResolved ? 'true' : '',
  sendSurvey: s.sendSurvey ? 'true' : '',
})

async function page(
  ctx: HttpRequestContext,
  extra: { failure?: FormFailure; saved?: string; values?: Values; version?: number },
  status?: number
): Promise<HttpResponse> {
  const settings = await ctx.queries.ask(GetHelpdeskSettings, {})
  return respond.view(
    'helpdesk::settings',
    {
      values: valuesOf(settings),
      version: settings.version,
      editable: true,
      options: { defaultPriority: HelpdeskSettingsDefaultPriorityOptions, },
      links: { action: ctx.url('settings.update') },
      ...extra,
    },
    status
  )
}

export const show = (ctx: HttpRequestContext) => page(ctx, ctx.query.saved === '1' ? { saved: __('Ayarlar kaydedildi.') } : {})

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v: Values = {
    defaultPriority: str(ctx.body.defaultPriority).trim(),
    reopenDays: str(ctx.body.reopenDays).trim(),
    autoCloseDays: str(ctx.body.autoCloseDays).trim(),
    notifyResolved: flag(ctx.body.notifyResolved) ? 'true' : '',
    sendSurvey: flag(ctx.body.sendSurvey) ? 'true' : '',
  }
  const version = Number(ctx.body.version)
  try {
    await ctx.commands.dispatch(UpdateHelpdeskSettings, {
      ...(v.defaultPriority ? { defaultPriority: v.defaultPriority as HelpdeskSettingsDefaultPriority } : {}),
      ...(v.reopenDays ? { reopenDays: Number(v.reopenDays) } : {}),
      ...(v.autoCloseDays ? { autoCloseDays: Number(v.autoCloseDays) } : {}),
      notifyResolved: v.notifyResolved === 'true',
      sendSurvey: v.sendSurvey === 'true',
      version,
    })
    return respond.redirect(`${ctx.url('settings.show')}?saved=1`)
  } catch (error) {
    // Formun okuduğu sürüm korunur; başkasının değişikliği yeniden gönderimde ezilmez.
    return page(ctx, { values: v, version, failure: formFailure(error) }, 422)
  }
}
