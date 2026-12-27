/**
 * Cari ayarları ekranı (Modül Kitapçığı contacts, "Ayarlar").
 */
import { __ } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetContactsSettings, GetPartnerLookups, UpdateContactsSettings } from '../../../contracts/index.ts'
import { flag, formFailure, list, str, type FormFailure } from '../form-errors.ts'

type Values = Record<string, unknown>

async function page(ctx: HttpRequestContext, values?: Values, extra: { failure?: FormFailure; saved?: string } = {}) {
  const [settings, lk, canEdit] = await Promise.all([
    ctx.queries.ask(GetContactsSettings, {}),
    ctx.queries.ask(GetPartnerLookups, { sets: ['currencies', 'users'] }),
    ctx.can('contacts.settings.manage'),
  ])
  return respond.view(
    'contacts::settings',
    {
      ...extra,
      canEdit,
      values: values ?? { ...settings },
      version: settings.version,
      currencyOptions: lk.currencies.map((c) => ({ value: c.code, label: `${c.code} · ${c.name}` })),
      userOptions: lk.users.map((u) => ({ value: u.id, label: u.name })),
      links: {
        action: ctx.url('settings.update'),
        sequences: '/base/sequences',
      },
    },
    extra.failure ? 422 : 200
  )
}

export async function show(ctx: HttpRequestContext): Promise<HttpResponse> {
  return page(ctx, undefined, ctx.query.saved === '1' ? { saved: __('Cari ayarları kaydedildi.') } : {})
}

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values = {
    requirePhone: flag(ctx.body.requirePhone),
    requireEmail: flag(ctx.body.requireEmail),
    duplicateByName: flag(ctx.body.duplicateByName),
    duplicateByPhone: flag(ctx.body.duplicateByPhone),
    duplicateByEmail: flag(ctx.body.duplicateByEmail),
    defaultCreditLimit: str(ctx.body.defaultCreditLimit),
    defaultCreditCurrency: str(ctx.body.defaultCreditCurrency),
    riskBehavior: str(ctx.body.riskBehavior) || 'warn',
    riskNotifyUserIds: list(ctx.body.riskNotifyUserIds),
    duplicateOwnerUserId: str(ctx.body.duplicateOwnerUserId),
  }
  try {
    const { defaultCreditLimit, defaultCreditCurrency, duplicateOwnerUserId, ...rest } = values
    await ctx.commands.dispatch(UpdateContactsSettings, {
      ...rest,
      riskBehavior: values.riskBehavior as 'warn' | 'block',
      version: Number(ctx.body.version),
      ...(defaultCreditLimit ? { defaultCreditLimit } : {}),
      ...(defaultCreditCurrency ? { defaultCreditCurrency } : {}),
      ...(duplicateOwnerUserId ? { duplicateOwnerUserId } : {}),
    })
    return respond.redirect(`${ctx.url('settings.show')}?saved=1`)
  } catch (error) {
    return page(ctx, values, { failure: formFailure(error) })
  }
}
