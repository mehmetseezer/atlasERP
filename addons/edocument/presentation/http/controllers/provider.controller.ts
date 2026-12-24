/** e-Belge · Kurulum · Entegratör. */
import { respond, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import { GetProviderSettings, UpdateProviderSettings } from '../../../contracts/index.ts'
import { formFailure, str, type FormFailure } from '../form-errors.ts'

type Values = { providerCode: string; environment: string; senderAlias: string }

async function page(
  ctx: HttpRequestContext,
  extra: { saved?: string; failure?: FormFailure; values?: Values },
  status?: number
): Promise<HttpResponse> {
  const p = await ctx.queries.ask(GetProviderSettings, {})
  const active = p.available.find((x) => x.code === p.providerCode)
  return respond.view(
    'edocument::provider',
    {
      ...extra,
      values: extra.values ?? { providerCode: p.providerCode, environment: p.environment, senderAlias: p.senderAlias },
      version: p.version,
      isTest: p.providerCode === 'test',
      description: active?.description ?? '',
      providers: p.available.map((x) => ({ value: x.code, label: x.name })),
      environments: [
        { value: 'test', label: 'Test' },
        { value: 'live', label: 'Canlı' },
      ],
      links: { action: ctx.url('provider.update') },
    },
    status
  )
}
export const show = (ctx: HttpRequestContext) =>
  page(ctx, ctx.query.saved === '1' ? { saved: 'Entegratör ayarı kaydedildi.' } : {})

export async function update(ctx: HttpRequestContext): Promise<HttpResponse> {
  const values: Values = {
    providerCode: str(ctx.body.providerCode),
    environment: str(ctx.body.environment),
    senderAlias: str(ctx.body.senderAlias).trim(),
  }
  try {
    await ctx.commands.dispatch(UpdateProviderSettings, {
      ...values,
      environment: values.environment as 'test' | 'live',
      version: Number(ctx.body.version),
    })
    return respond.redirect(`${ctx.url('provider.show')}?saved=1`)
  } catch (error) {
    return page(ctx, { values, failure: formFailure(error) }, 422)
  }
}
