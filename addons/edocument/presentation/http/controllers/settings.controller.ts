/** e-Belge · Kurulum · e-Belge ayarları. */
import { __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  GetEDocumentSettings,
  ListInboxUsers,
  UpdateEDocumentSettings,
  type EDocumentSettingsDto,
  type InvoiceProfileDto,
} from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'
import { DELIVERY, PROFILE, toOptions } from '../labels.ts'

const KEYS = [
  'efaturaSince',
  'earsivSince',
  'eirsaliyeSince',
  'defaultProfile',
  'earsivDelivery',
  'autoSend',
  'taxpayerCacheHours',
  'senderCity',
  'senderDistrict',
] as const
type Values = Record<(typeof KEYS)[number], string>
type Users = readonly string[]
type Extra = { failure?: FormFailure; saved?: string; values?: Values; inboxUserIds?: Users }

const valuesOf = (s: EDocumentSettingsDto) => Object.fromEntries(KEYS.map((k) => [k, String(s[k])])) as Values

async function page(ctx: HttpRequestContext, extra: Extra, status?: number): Promise<HttpResponse> {
  const [s, users] = await Promise.all([ctx.queries.ask(GetEDocumentSettings, {}), ctx.queries.ask(ListInboxUsers, {})])
  return respond.view(
    'edocument::settings',
    {
      ...extra,
      values: extra.values ?? valuesOf(s),
      inboxUserIds: extra.inboxUserIds ?? s.inboxUserIds,
      users: users.map((u) => ({ value: u.id, label: u.name })),
      version: s.version,
      profiles: [
        { value: 'TEMELFATURA', label: PROFILE.TEMELFATURA },
        { value: 'TICARIFATURA', label: PROFILE.TICARIFATURA },
      ],
      deliveries: toOptions(DELIVERY),
      sending: [
        { value: 'true', label: __('Fatura kesinleşince hemen') },
        { value: 'false', label: __('Elle') },
      ],
      links: { action: ctx.url('settings.update'), series: ctx.url('series.index') },
    },
    status
  )
}
export const show = (ctx: HttpRequestContext) =>
  page(ctx, ctx.query.saved === '1' ? { saved: __('e-Belge ayarları kaydedildi.') } : {})

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values = Object.fromEntries(KEYS.map((k) => [k, str(ctx.body[k]).trim()])) as Values
  const picked = ctx.body.inboxUserIds
  const inboxUserIds = (Array.isArray(picked) ? picked : [picked]).map(str).filter(Boolean)
  try {
    await ctx.commands.dispatch(UpdateEDocumentSettings, {
      ...values,
      inboxUserIds,
      defaultProfile: values.defaultProfile as InvoiceProfileDto,
      earsivDelivery: values.earsivDelivery as 'electronic' | 'paper',
      autoSend: values.autoSend === 'true',
      taxpayerCacheHours: Number(values.taxpayerCacheHours),
      version: Number(ctx.body.version),
    })
    return respond.redirect(`${ctx.url('settings.show')}?saved=1`)
  } catch (error) {
    return page(ctx, { values, inboxUserIds, failure: formFailure(error) }, 422)
  }
}
