/** Bordro · Bordro ayarları ekranı (üreten: atlas make:settings). */
import { __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  GetPayrollSettings,
  ListPayrollUsers,
  UpdatePayrollSettings,
  PayrollSettingsDayBasisOptions,
  type PayrollSettingsDayBasis,
  type PayrollSettingsDto,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

interface Values {
  dayBasis: string
  paySickDays: string
  monthlyHours: string
  paymentDay: string
  responsibleUserId: string
  pensionProvider: string
}

const valuesOf = (s: PayrollSettingsDto): Values => ({
  dayBasis: s.dayBasis ?? '',
  paySickDays: s.paySickDays ? 'true' : '',
  monthlyHours: s.monthlyHours === null ? '' : String(s.monthlyHours),
  paymentDay: s.paymentDay === null ? '' : String(s.paymentDay),
  responsibleUserId: s.responsibleUserId ?? '',
  pensionProvider: s.pensionProvider,
})

async function page(
  ctx: HttpRequestContext,
  extra: { failure?: FormFailure; saved?: string; values?: Values; version?: number },
  status?: number
): Promise<HttpResponse> {
  const settings = await ctx.queries.ask(GetPayrollSettings, {})
  const users = await ctx.queries.ask(ListPayrollUsers, {})
  return respond.view(
    'payroll::settings',
    {
      values: valuesOf(settings),
      version: settings.version,
      editable: true,
      // Kullanıcı listesini göremeyen kendini seçebilir.
      options: { dayBasis: PayrollSettingsDayBasisOptions, responsibleUserId: users.length || !ctx.userId ? users : [{ value: ctx.userId, label: __('Ben') }] },
      links: { action: ctx.url('settings.update') },
      ...extra,
    },
    status
  )
}

export const show = (ctx: HttpRequestContext) => page(ctx, ctx.query.saved === '1' ? { saved: __('Ayarlar kaydedildi.') } : {})

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v: Values = {
    dayBasis: str(ctx.body.dayBasis).trim(),
    paySickDays: flag(ctx.body.paySickDays) ? 'true' : '',
    monthlyHours: str(ctx.body.monthlyHours).trim(),
    paymentDay: str(ctx.body.paymentDay).trim(),
    responsibleUserId: str(ctx.body.responsibleUserId),
    pensionProvider: str(ctx.body.pensionProvider).trim(),
  }
  const version = Number(ctx.body.version)
  try {
    await ctx.commands.dispatch(UpdatePayrollSettings, {
      ...(v.dayBasis ? { dayBasis: v.dayBasis as PayrollSettingsDayBasis } : {}),
      paySickDays: v.paySickDays === 'true',
      ...(v.monthlyHours ? { monthlyHours: Number(v.monthlyHours) } : {}),
      ...(v.paymentDay ? { paymentDay: Number(v.paymentDay) } : {}),
      ...(v.responsibleUserId ? { responsibleUserId: v.responsibleUserId } : {}),
      pensionProvider: v.pensionProvider,
      version,
    })
    return respond.redirect(`${ctx.url('settings.show')}?saved=1`)
  } catch (error) {
    // Formun okuduğu sürüm korunur; başkasının değişikliği yeniden gönderimde ezilmez.
    return page(ctx, { values: v, version, failure: formFailure(error) }, 422)
  }
}
