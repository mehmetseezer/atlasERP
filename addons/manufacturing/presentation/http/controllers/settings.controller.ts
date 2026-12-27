/** Üretim · Üretim ayarları ekranı (üreten: atlas make:settings). */
import { __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  GetManufacturingSettings,
  UpdateManufacturingSettings,
  ManufacturingSettingsConsumptionOptions,
  type ManufacturingSettingsConsumption,
  ManufacturingSettingsMakeToOrderOptions,
  type ManufacturingSettingsMakeToOrder,
  ManufacturingSettingsShopfloorSignInOptions,
  type ManufacturingSettingsShopfloorSignIn,
  type ManufacturingSettingsDto,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

interface Values {
  consumption: string
  enforceSequence: string
  overTolerance: string
  overheadRate: string
  makeToOrder: string
  mrpHorizonDays: string
  mrpFreezeDays: string
  mrpLateSupplyDays: string
  mrpBuyLeadDays: string
  mrpProduceLeadDays: string
  mrpSafetyStock: string
  mrpActions: string
  mrpAdvanceMargin: string
  mrpPostponeMargin: string
  mrpNightly: string
  shopfloorSignIn: string
}

const valuesOf = (s: ManufacturingSettingsDto): Values => ({
  consumption: s.consumption ?? '',
  enforceSequence: s.enforceSequence ? 'true' : '',
  overTolerance: s.overTolerance ?? '',
  overheadRate: s.overheadRate ?? '',
  makeToOrder: s.makeToOrder ?? '',
  mrpHorizonDays: s.mrpHorizonDays === null ? '' : String(s.mrpHorizonDays),
  mrpFreezeDays: s.mrpFreezeDays === null ? '' : String(s.mrpFreezeDays),
  mrpLateSupplyDays: s.mrpLateSupplyDays === null ? '' : String(s.mrpLateSupplyDays),
  mrpBuyLeadDays: s.mrpBuyLeadDays === null ? '' : String(s.mrpBuyLeadDays),
  mrpProduceLeadDays: s.mrpProduceLeadDays === null ? '' : String(s.mrpProduceLeadDays),
  mrpSafetyStock: s.mrpSafetyStock ? 'true' : '',
  mrpActions: s.mrpActions ? 'true' : '',
  mrpAdvanceMargin: s.mrpAdvanceMargin === null ? '' : String(s.mrpAdvanceMargin),
  mrpPostponeMargin: s.mrpPostponeMargin === null ? '' : String(s.mrpPostponeMargin),
  mrpNightly: s.mrpNightly ? 'true' : '',
  shopfloorSignIn: s.shopfloorSignIn ?? '',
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
      options: { consumption: ManufacturingSettingsConsumptionOptions, makeToOrder: ManufacturingSettingsMakeToOrderOptions, shopfloorSignIn: ManufacturingSettingsShopfloorSignInOptions, },
      links: { action: ctx.url('settings.update') },
      ...extra,
    },
    status
  )
}

export const show = (ctx: HttpRequestContext) => page(ctx, ctx.query.saved === '1' ? { saved: __('Ayarlar kaydedildi.') } : {})

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v: Values = {
    consumption: str(ctx.body.consumption).trim(),
    enforceSequence: flag(ctx.body.enforceSequence) ? 'true' : '',
    overTolerance: str(ctx.body.overTolerance).trim(),
    overheadRate: str(ctx.body.overheadRate).trim(),
    makeToOrder: str(ctx.body.makeToOrder).trim(),
    mrpHorizonDays: str(ctx.body.mrpHorizonDays).trim(),
    mrpFreezeDays: str(ctx.body.mrpFreezeDays).trim(),
    mrpLateSupplyDays: str(ctx.body.mrpLateSupplyDays).trim(),
    mrpBuyLeadDays: str(ctx.body.mrpBuyLeadDays).trim(),
    mrpProduceLeadDays: str(ctx.body.mrpProduceLeadDays).trim(),
    mrpSafetyStock: flag(ctx.body.mrpSafetyStock) ? 'true' : '',
    mrpActions: flag(ctx.body.mrpActions) ? 'true' : '',
    mrpAdvanceMargin: str(ctx.body.mrpAdvanceMargin).trim(),
    mrpPostponeMargin: str(ctx.body.mrpPostponeMargin).trim(),
    mrpNightly: flag(ctx.body.mrpNightly) ? 'true' : '',
    shopfloorSignIn: str(ctx.body.shopfloorSignIn).trim(),
  }
  const version = Number(ctx.body.version)
  try {
    await ctx.commands.dispatch(UpdateManufacturingSettings, {
      ...(v.consumption ? { consumption: v.consumption as ManufacturingSettingsConsumption } : {}),
      enforceSequence: v.enforceSequence === 'true',
      ...(v.overTolerance ? { overTolerance: v.overTolerance } : {}),
      ...(v.overheadRate ? { overheadRate: v.overheadRate } : {}),
      ...(v.makeToOrder ? { makeToOrder: v.makeToOrder as ManufacturingSettingsMakeToOrder } : {}),
      ...(v.mrpHorizonDays ? { mrpHorizonDays: Number(v.mrpHorizonDays) } : {}),
      ...(v.mrpFreezeDays ? { mrpFreezeDays: Number(v.mrpFreezeDays) } : {}),
      ...(v.mrpLateSupplyDays ? { mrpLateSupplyDays: Number(v.mrpLateSupplyDays) } : {}),
      ...(v.mrpBuyLeadDays ? { mrpBuyLeadDays: Number(v.mrpBuyLeadDays) } : {}),
      ...(v.mrpProduceLeadDays ? { mrpProduceLeadDays: Number(v.mrpProduceLeadDays) } : {}),
      mrpSafetyStock: v.mrpSafetyStock === 'true',
      mrpActions: v.mrpActions === 'true',
      ...(v.mrpAdvanceMargin ? { mrpAdvanceMargin: Number(v.mrpAdvanceMargin) } : {}),
      ...(v.mrpPostponeMargin ? { mrpPostponeMargin: Number(v.mrpPostponeMargin) } : {}),
      mrpNightly: v.mrpNightly === 'true',
      ...(v.shopfloorSignIn ? { shopfloorSignIn: v.shopfloorSignIn as ManufacturingSettingsShopfloorSignIn } : {}),
      version,
    })
    return respond.redirect(`${ctx.url('settings.show')}?saved=1`)
  } catch (error) {
    // Formun okuduğu sürüm korunur; başkasının değişikliği yeniden gönderimde ezilmez.
    return page(ctx, { values: v, version, failure: formFailure(error) }, 422)
  }
}
