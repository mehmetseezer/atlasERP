/** Sabit kıymetler · Sabit kıymet ayarları ekranı (üreten: atlas make:settings). */
import { __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  GetAssetsSettings,
  UpdateAssetsSettings,
  type AssetsSettingsDto,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

interface Values {
  decliningMaxRate: string
  directExpenseLimit: string
  prorataAll: string
}

const valuesOf = (s: AssetsSettingsDto): Values => ({
  decliningMaxRate: s.decliningMaxRate ?? '',
  directExpenseLimit: s.directExpenseLimit ?? '',
  prorataAll: s.prorataAll ? 'true' : '',
})

async function page(
  ctx: HttpRequestContext,
  extra: { failure?: FormFailure; saved?: string; values?: Values; version?: number },
  status?: number
): Promise<HttpResponse> {
  const settings = await ctx.queries.ask(GetAssetsSettings, {})
  return respond.view(
    'assets::settings',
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
    decliningMaxRate: str(ctx.body.decliningMaxRate).trim(),
    directExpenseLimit: str(ctx.body.directExpenseLimit).trim(),
    prorataAll: flag(ctx.body.prorataAll) ? 'true' : '',
  }
  const version = Number(ctx.body.version)
  try {
    await ctx.commands.dispatch(UpdateAssetsSettings, {
      ...(v.decliningMaxRate ? { decliningMaxRate: v.decliningMaxRate } : {}),
      ...(v.directExpenseLimit ? { directExpenseLimit: v.directExpenseLimit } : {}),
      prorataAll: v.prorataAll === 'true',
      version,
    })
    return respond.redirect(`${ctx.url('settings.show')}?saved=1`)
  } catch (error) {
    // Formun okuduğu sürüm korunur; başkasının değişikliği yeniden gönderimde ezilmez.
    return page(ctx, { values: v, version, failure: formFailure(error) }, 422)
  }
}
