/** Proje · Proje ayarları ekranı (üreten: atlas make:settings). */
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  GetProjectSettings,
  UpdateProjectSettings,
  ProjectSettingsTimeUnitOptions,
  type ProjectSettingsTimeUnit,
  type ProjectSettingsDto,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

interface Values {
  timeUnit: string
  dailyLimit: string
  requireApproval: string
  budgetAlert: string
}

const valuesOf = (s: ProjectSettingsDto): Values => ({
  timeUnit: s.timeUnit ?? '',
  dailyLimit: s.dailyLimit ?? '',
  requireApproval: s.requireApproval ? 'true' : '',
  budgetAlert: s.budgetAlert === null ? '' : String(s.budgetAlert),
})

async function page(
  ctx: HttpRequestContext,
  extra: { failure?: FormFailure; saved?: string; values?: Values; version?: number },
  status?: number
): Promise<HttpResponse> {
  const settings = await ctx.queries.ask(GetProjectSettings, {})
  return respond.view(
    'project::settings',
    {
      values: valuesOf(settings),
      version: settings.version,
      editable: true,
      options: { timeUnit: ProjectSettingsTimeUnitOptions, },
      links: { action: ctx.url('settings.update') },
      ...extra,
    },
    status
  )
}

export const show = (ctx: HttpRequestContext) => page(ctx, ctx.query.saved === '1' ? { saved: 'Ayarlar kaydedildi.' } : {})

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v: Values = {
    timeUnit: str(ctx.body.timeUnit).trim(),
    dailyLimit: str(ctx.body.dailyLimit).trim(),
    requireApproval: flag(ctx.body.requireApproval) ? 'true' : '',
    budgetAlert: str(ctx.body.budgetAlert).trim(),
  }
  const version = Number(ctx.body.version)
  try {
    await ctx.commands.dispatch(UpdateProjectSettings, {
      ...(v.timeUnit ? { timeUnit: v.timeUnit as ProjectSettingsTimeUnit } : {}),
      ...(v.dailyLimit ? { dailyLimit: v.dailyLimit } : {}),
      requireApproval: v.requireApproval === 'true',
      ...(v.budgetAlert ? { budgetAlert: Number(v.budgetAlert) } : {}),
      version,
    })
    return respond.redirect(`${ctx.url('settings.show')}?saved=1`)
  } catch (error) {
    // Formun okuduğu sürüm korunur; başkasının değişikliği yeniden gönderimde ezilmez.
    return page(ctx, { values: v, version, failure: formFailure(error) }, 422)
  }
}
