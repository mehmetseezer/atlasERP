/** İnsan kaynakları · İnsan kaynakları ayarları ekranı (üreten: atlas make:settings). */
import { AuthorizationError, __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  GetHrSettings,
  ListEmployeeLinkChoices,
  UpdateHrSettings,
  type HrSettingsDto,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

interface Values {
  saturdayWorkday: string
  sundayWorkday: string
  allowAdvance: string
  probationMonths: string
  accrualFrom: string
  expensePaymentDays: string
  sgkTrackingFrom: string
  sgkSameDay: string
  responsibleUserId: string
}

const valuesOf = (s: HrSettingsDto): Values => ({
  saturdayWorkday: s.saturdayWorkday ? 'true' : '',
  sundayWorkday: s.sundayWorkday ? 'true' : '',
  allowAdvance: s.allowAdvance ? 'true' : '',
  probationMonths: s.probationMonths === null ? '' : String(s.probationMonths),
  accrualFrom: s.accrualFrom ?? '',
  expensePaymentDays: s.expensePaymentDays === null ? '' : String(s.expensePaymentDays),
  sgkTrackingFrom: s.sgkTrackingFrom ?? '',
  sgkSameDay: s.sgkSameDay ? 'true' : '',
  responsibleUserId: s.responsibleUserId ?? '',
})

/** Kullanıcı listesini göremeyen kendini seçebilir. */
async function userOptions(ctx: HttpRequestContext) {
  try {
    return await ctx.queries.ask(ListEmployeeLinkChoices, { source: 'baseUser' })
  } catch (error) {
    if (error instanceof AuthorizationError) return ctx.userId ? [{ value: ctx.userId, label: __('Ben') }] : []
    throw error
  }
}

async function page(
  ctx: HttpRequestContext,
  extra: { failure?: FormFailure; saved?: string; values?: Values; version?: number },
  status?: number
): Promise<HttpResponse> {
  const settings = await ctx.queries.ask(GetHrSettings, {})
  return respond.view(
    'hr::settings',
    {
      values: valuesOf(settings),
      version: settings.version,
      editable: true,
      options: { responsibleUserId: await userOptions(ctx) },
      links: { action: ctx.url('settings.update') },
      ...extra,
    },
    status
  )
}

export const show = (ctx: HttpRequestContext) => page(ctx, ctx.query.saved === '1' ? { saved: __('Ayarlar kaydedildi.') } : {})

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v: Values = {
    saturdayWorkday: flag(ctx.body.saturdayWorkday) ? 'true' : '',
    sundayWorkday: flag(ctx.body.sundayWorkday) ? 'true' : '',
    allowAdvance: flag(ctx.body.allowAdvance) ? 'true' : '',
    probationMonths: str(ctx.body.probationMonths).trim(),
    accrualFrom: str(ctx.body.accrualFrom).trim(),
    expensePaymentDays: str(ctx.body.expensePaymentDays).trim(),
    sgkTrackingFrom: str(ctx.body.sgkTrackingFrom).trim(),
    sgkSameDay: flag(ctx.body.sgkSameDay) ? 'true' : '',
    responsibleUserId: str(ctx.body.responsibleUserId),
  }
  const version = Number(ctx.body.version)
  try {
    await ctx.commands.dispatch(UpdateHrSettings, {
      saturdayWorkday: v.saturdayWorkday === 'true',
      sundayWorkday: v.sundayWorkday === 'true',
      allowAdvance: v.allowAdvance === 'true',
      ...(v.probationMonths ? { probationMonths: Number(v.probationMonths) } : {}),
      ...(v.accrualFrom ? { accrualFrom: v.accrualFrom } : {}),
      ...(v.expensePaymentDays ? { expensePaymentDays: Number(v.expensePaymentDays) } : {}),
      ...(v.sgkTrackingFrom ? { sgkTrackingFrom: v.sgkTrackingFrom } : {}),
      sgkSameDay: v.sgkSameDay === 'true',
      ...(v.responsibleUserId ? { responsibleUserId: v.responsibleUserId } : {}),
      version,
    })
    return respond.redirect(`${ctx.url('settings.show')}?saved=1`)
  } catch (error) {
    // Formun okuduğu sürüm korunur; başkasının değişikliği yeniden gönderimde ezilmez.
    return page(ctx, { values: v, version, failure: formFailure(error) }, 422)
  }
}
