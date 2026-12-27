/** Filo · Filo ayarları ekranı (üreten: atlas make:settings). */
import { __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  GetFleetSettings,
  UpdateFleetSettings,
  FleetSettingsCardColumnsOptions,
  type FleetSettingsCardColumns,
  FleetSettingsCostCenterOptions,
  type FleetSettingsCostCenter,
  type FleetSettingsDto,
} from '../../../contracts/index.ts'
import { flag, formFailure, str, type FormFailure } from '../form-errors.ts'

interface Values {
  reminderDays: string
  requireFullTank: string
  consumptionTolerance: string
  serviceLeadKm: string
  serviceLeadDays: string
  openMtv: string
  cardColumns: string
  costCenter: string
  vatRate: string
}

const valuesOf = (s: FleetSettingsDto): Values => ({
  reminderDays: s.reminderDays,
  requireFullTank: s.requireFullTank ? 'true' : '',
  consumptionTolerance: s.consumptionTolerance === null ? '' : String(s.consumptionTolerance),
  serviceLeadKm: s.serviceLeadKm === null ? '' : String(s.serviceLeadKm),
  serviceLeadDays: s.serviceLeadDays === null ? '' : String(s.serviceLeadDays),
  openMtv: s.openMtv ? 'true' : '',
  cardColumns: s.cardColumns ?? '',
  costCenter: s.costCenter ?? '',
  vatRate: s.vatRate === null ? '' : String(s.vatRate),
})

async function page(
  ctx: HttpRequestContext,
  extra: { failure?: FormFailure; saved?: string; values?: Values; version?: number },
  status?: number
): Promise<HttpResponse> {
  const settings = await ctx.queries.ask(GetFleetSettings, {})
  return respond.view(
    'fleet::settings',
    {
      values: valuesOf(settings),
      version: settings.version,
      editable: true,
      options: { cardColumns: FleetSettingsCardColumnsOptions, costCenter: FleetSettingsCostCenterOptions, },
      links: { action: ctx.url('settings.update') },
      ...extra,
    },
    status
  )
}

export const show = (ctx: HttpRequestContext) => page(ctx, ctx.query.saved === '1' ? { saved: __('Ayarlar kaydedildi.') } : {})

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const v: Values = {
    reminderDays: str(ctx.body.reminderDays).trim(),
    requireFullTank: flag(ctx.body.requireFullTank) ? 'true' : '',
    consumptionTolerance: str(ctx.body.consumptionTolerance).trim(),
    serviceLeadKm: str(ctx.body.serviceLeadKm).trim(),
    serviceLeadDays: str(ctx.body.serviceLeadDays).trim(),
    openMtv: flag(ctx.body.openMtv) ? 'true' : '',
    cardColumns: str(ctx.body.cardColumns).trim(),
    costCenter: str(ctx.body.costCenter).trim(),
    vatRate: str(ctx.body.vatRate).trim(),
  }
  const version = Number(ctx.body.version)
  try {
    await ctx.commands.dispatch(UpdateFleetSettings, {
      reminderDays: v.reminderDays,
      requireFullTank: v.requireFullTank === 'true',
      ...(v.consumptionTolerance ? { consumptionTolerance: Number(v.consumptionTolerance) } : {}),
      ...(v.serviceLeadKm ? { serviceLeadKm: Number(v.serviceLeadKm) } : {}),
      ...(v.serviceLeadDays ? { serviceLeadDays: Number(v.serviceLeadDays) } : {}),
      openMtv: v.openMtv === 'true',
      ...(v.cardColumns ? { cardColumns: v.cardColumns as FleetSettingsCardColumns } : {}),
      ...(v.costCenter ? { costCenter: v.costCenter as FleetSettingsCostCenter } : {}),
      ...(v.vatRate ? { vatRate: Number(v.vatRate) } : {}),
      version,
    })
    return respond.redirect(`${ctx.url('settings.show')}?saved=1`)
  } catch (error) {
    // Formun okuduğu sürüm korunur; başkasının değişikliği yeniden gönderimde ezilmez.
    return page(ctx, { values: v, version, failure: formFailure(error) }, 422)
  }
}
