/** Genel muhasebe · Kurulum · Muhasebe parametreleri. */
import { __, decimalText } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { ELedgerOptions, GetAccountingSettings, GetSettingsLookups, TaxpayerOptions, UpdateAccountingSettings, WithholdingOptions } from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

const KEYS = ['approvalThreshold', 'vatPayableAccountCode', 'vatCarriedAccountCode', 'taxRate', 'taxpayerType', 'withholdingFrequency', 'eLedger', 'taxTrackingStart', 'taxNoticeDays', 'responsibleUserId'] as const
type Values = Record<(typeof KEYS)[number], string>
type Extra = { failure?: FormFailure; saved?: string; values?: Values }

async function page(ctx: HttpRequestContext, extra: Extra, status?: number): Promise<HttpResponse> {
  const [s, { users }] = await Promise.all([ctx.queries.ask(GetAccountingSettings, {}), ctx.queries.ask(GetSettingsLookups, {})])
  const values = extra.values ?? { ...s, approvalThreshold: decimalText(s.approvalThreshold), taxRate: decimalText(s.taxRate), taxNoticeDays: String(s.taxNoticeDays) }
  return respond.view(
    'accounting::settings',
    {
      ...extra,
      values,
      version: s.version,
      options: { taxpayers: TaxpayerOptions, withholding: WithholdingOptions, eLedger: ELedgerOptions, users: users.map((u) => ({ value: u.id, label: u.name })) },
      links: { action: ctx.url('settings.update') },
    },
    status
  )
}
export const show = (ctx: HttpRequestContext) =>
  page(ctx, ctx.query.saved === '1' ? { saved: __('Muhasebe parametreleri kaydedildi.') } : {})

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values = Object.fromEntries(KEYS.map((k) => [k, str(ctx.body[k]).trim()])) as Values
  try {
    await ctx.commands.dispatch(UpdateAccountingSettings, {
      ...values,
      taxpayerType: values.taxpayerType as 'corporate',
      withholdingFrequency: values.withholdingFrequency as 'monthly',
      eLedger: values.eLedger as 'none',
      taxNoticeDays: (values.taxNoticeDays === '' ? 0 : Number(values.taxNoticeDays)),
      version: Number(ctx.body.version),
    })
    return respond.redirect(`${ctx.url('settings.show')}?saved=1`)
  } catch (error) {
    return page(ctx, { values, failure: formFailure(error) }, 422)
  }
}
