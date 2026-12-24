/** e-Belge · Kurulum · e-Belge ayarları. */
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  GetEDocumentSettings,
  UpdateEDocumentSettings,
  type EDocumentSettingsDto,
  type InvoiceProfileDto,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import { DELIVERY, PROFILE, toOptions } from '../labels.ts'

const KEYS = [
  'efaturaSince',
  'earsivSince',
  'defaultProfile',
  'earsivDelivery',
  'autoSend',
  'taxpayerCacheHours',
  'senderCity',
  'senderDistrict',
] as const
type Values = Record<(typeof KEYS)[number], string>
type Extra = { failure?: FormFailure; saved?: string; values?: Values }

const valuesOf = (s: EDocumentSettingsDto) => Object.fromEntries(KEYS.map((k) => [k, String(s[k])])) as Values

async function page(ctx: HttpRequestContext, extra: Extra, status?: number): Promise<HttpResponse> {
  const s = await ctx.queries.ask(GetEDocumentSettings, {})
  return respond.view(
    'edocument::settings',
    {
      ...extra,
      values: extra.values ?? valuesOf(s),
      version: s.version,
      profiles: [
        { value: 'TEMELFATURA', label: PROFILE.TEMELFATURA },
        { value: 'TICARIFATURA', label: PROFILE.TICARIFATURA },
      ],
      deliveries: toOptions(DELIVERY),
      sending: [
        { value: 'true', label: 'Fatura kesinleşince hemen' },
        { value: 'false', label: 'Elle' },
      ],
      links: { action: ctx.url('settings.update'), series: ctx.url('series.index') },
    },
    status
  )
}
export const show = (ctx: HttpRequestContext) =>
  page(ctx, ctx.query.saved === '1' ? { saved: 'e-Belge ayarları kaydedildi.' } : {})

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values = Object.fromEntries(KEYS.map((k) => [k, str(ctx.body[k]).trim()])) as Values
  try {
    await ctx.commands.dispatch(UpdateEDocumentSettings, {
      ...values,
      defaultProfile: values.defaultProfile as InvoiceProfileDto,
      earsivDelivery: values.earsivDelivery as 'electronic' | 'paper',
      autoSend: values.autoSend === 'true',
      taxpayerCacheHours: Number(values.taxpayerCacheHours),
      version: Number(ctx.body.version),
    })
    return respond.redirect(`${ctx.url('settings.show')}?saved=1`)
  } catch (error) {
    return page(ctx, { values, failure: formFailure(error) }, 422)
  }
}
