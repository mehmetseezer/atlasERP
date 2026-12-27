/** e-Belge · Kurulum · Entegratör: kurulu entegratörler, seçilenin bağlantı bilgileri ve bağlantı sınaması. */
import { __, translated } from '@atlas/kernel'
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  GetProviderSettings,
  TestProviderConnection,
  UpdateProviderSettings,
  type ProviderConnectionDto,
  type ProviderEnvironment,
} from '../../../contracts/index.ts'
import { dateTime, flag, formFailure, str, type FormFailure } from '../form-errors.ts'

const ENVIRONMENT: Record<ProviderEnvironment, string> = translated({ test: 'Test', live: 'Canlı' })
const TEST = translated({
  '': { text: 'Sınanmadı', variant: 'neutral' },
  running: { text: 'Sınanıyor', variant: 'info' },
  ok: { text: 'Bağlandı', variant: 'success' },
  failed: { text: 'Bağlanamadı', variant: 'danger' },
} as const)
type Key = { providerCode: string; environment: ProviderEnvironment }
type Values = { senderAlias: string; settings: Record<string, string> }

const linkTo = (ctx: HttpRequestContext, k: Key, extra = '') =>
  `${ctx.url('provider.show')}?provider=${encodeURIComponent(k.providerCode)}&environment=${k.environment}${extra}`
const badgeOf = (c: ProviderConnectionDto) =>
  c.version === 0 && c.fields.length ? { text: __('Ayarlanmadı'), variant: 'neutral' } : TEST[c.test.status]

async function page(
  ctx: HttpRequestContext,
  key: { providerCode: string; environment: string },
  extra: { saved?: string; failure?: FormFailure; values?: Values } = {},
  status?: number
): Promise<HttpResponse> {
  const { active, connections } = await ctx.queries.ask(GetProviderSettings, {})
  const selected =
    connections.find((c) => c.providerCode === key.providerCode && c.environment === key.environment) ??
    connections.find((c) => c.isActive) ??
    connections[0]!
  const { values, ...rest } = extra
  return respond.view(
    'edocument::provider',
    {
      ...rest,
      missing: connections.some((c) => c.isActive) ? '' : active.providerCode,
      isTest: active.providerCode === 'test',
      rows: connections.map((c) => ({
        name: c.name,
        environment: ENVIRONMENT[c.environment],
        isActive: c.isActive,
        isSelected: c === selected,
        badge: badgeOf(c),
        href: linkTo(ctx, c),
      })),
      selected: {
        title: `${selected.name} · ${ENVIRONMENT[selected.environment]}`,
        providerCode: selected.providerCode,
        environment: selected.environment,
        description: selected.description,
        isActive: selected.isActive,
        senderAlias: values?.senderAlias ?? selected.senderAlias,
        fields: selected.fields.map((f) => ({
          ...f,
          name: `settings.${f.key}`,
          // Reddedilen formda da şifre geri yazılmaz.
          value: f.type === 'password' ? '' : (values?.settings[f.key] ?? f.value),
          hint: f.type === 'password' && f.isSet ? __('Kayıtlı. Değiştirmek için yenisini yazın.') : f.hint,
          options: [...f.options],
        })),
        canTest: selected.version > 0 && selected.test.status !== 'running',
        badge: badgeOf(selected),
        test: { message: selected.test.message, at: dateTime(selected.test.at), running: selected.test.status === 'running' },
        refresh: linkTo(ctx, selected),
        version: selected.version,
      },
      links: { action: ctx.url('provider.update'), test: ctx.url('provider.test') },
    },
    status
  )
}
export const show = (ctx: HttpRequestContext) =>
  page(
    ctx,
    { providerCode: str(ctx.query.provider), environment: str(ctx.query.environment) },
    ctx.query.saved === '1' ? { saved: __('Entegratör ayarı kaydedildi.') } : {}
  )

const keyOf = (ctx: HttpRequestContext): Key => ({
  providerCode: str(ctx.body.providerCode),
  environment: str(ctx.body.environment) as ProviderEnvironment,
})

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const key = keyOf(ctx)
  const values: Values = {
    senderAlias: str(ctx.body.senderAlias).trim(),
    // Gövde ayrıştırıcı "settings.<alan>" adlarını iç içe nesneye çevirir.
    settings: Object.fromEntries(
      Object.entries((ctx.body.settings ?? {}) as Record<string, unknown>).map(([k, v]) => [k, str(v)])
    ),
  }
  try {
    await ctx.commands.dispatch(UpdateProviderSettings, {
      ...key,
      ...values,
      activate: flag(ctx.body.activate),
      version: Number(ctx.body.version),
    })
    return respond.redirect(linkTo(ctx, key, '&saved=1'))
  } catch (error) {
    return page(ctx, key, { values, failure: formFailure(error) }, 422)
  }
}

export async function test(ctx: HttpRequestContext): Promise<HttpResponse> {
  const key = keyOf(ctx)
  try {
    await ctx.commands.dispatch(TestProviderConnection, key)
    return respond.redirect(linkTo(ctx, key))
  } catch (error) {
    return page(ctx, key, { failure: formFailure(error) }, 422)
  }
}
