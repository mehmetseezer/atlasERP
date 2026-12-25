/** e-Belge · Sorgu · Mükellef sorgula: e-Fatura kullanıcılığı ve alıcıya özel senaryo. */
import { respond, pageGrid, pageRequest, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  GetTaxpayer,
  RequestTaxpayerCheck,
  SetTaxpayerProfile,
  PageTaxpayers,
  type InvoiceProfileDto,
  type TaxpayerDto,
} from '../../../contracts/index.ts'
import { dateTime, dmy, formFailure, str, type FormFailure } from '../form-errors.ts'
import { PROFILE } from '../labels.ts'

const statusOf = (t: TaxpayerDto) =>
  !t.checkedAt
    ? { text: 'Sorgulanıyor', variant: 'info' }
    : t.isEInvoiceUser
      ? { text: 'e-Fatura kullanıcısı', variant: 'success' }
      : { text: 'Kullanıcı değil', variant: 'neutral' }

/** Hızlı süzgecin alanları */
const FIELDS = [
  { value: 'vkn', label: 'VKN / TCKN' },
  { value: 'title', label: 'Unvan' },
]

async function listPage(
  ctx: HttpRequestContext,
  extra: { saved?: string; failure?: FormFailure },
  status?: number
): Promise<HttpResponse> {
  const vkn = str(ctx.body.vkn) || str(ctx.query.vkn)
  const grid = pageRequest(ctx.query, FIELDS)
  const [page, canManage, found] = await Promise.all([
    ctx.queries.ask(PageTaxpayers, { grid }),
    ctx.can('edocument.settings.manage'),
    /^\d{10,11}$/.test(vkn) ? ctx.queries.ask(GetTaxpayer, { vkn }) : null,
  ])
  return respond.view(
    'edocument::taxpayers/index',
    {
      ...extra,
      vkn,
      found: found
        ? {
            vkn: found.vkn,
            badge: statusOf(found),
            pending: !found.checkedAt,
            aliases: found.aliases.join(', '),
            since: dmy(found.efaturaSince),
            profile: found.profile,
            checkedAt: dateTime(found.checkedAt),
            action: ctx.url('taxpayers.profile', { vkn: found.vkn }),
          }
        : null,
      canManage,
      profiles: [
        { value: 'TEMELFATURA', label: PROFILE.TEMELFATURA },
        { value: 'TICARIFATURA', label: PROFILE.TICARIFATURA },
      ],
      ...pageGrid(grid, page, FIELDS, (t) => ({
        vkn: t.vkn,
        title: t.title,
        badge: statusOf(t),
        since: dmy(t.efaturaSince),
        profile: t.profile ? PROFILE[t.profile] : '',
        checkedAt: dateTime(t.checkedAt),
        href: `${ctx.url('taxpayers.index')}?vkn=${t.vkn}`,
      })),
      links: { check: ctx.url('taxpayers.check'), index: ctx.url('taxpayers.index') },
    },
    status
  )
}

const SAVED: Record<string, string> = {
  check: 'Sorgu kuyruğa alındı; sonuç birkaç saniye içinde gelir.',
  profile: 'Alıcının senaryosu kaydedildi.',
}
export const index = (ctx: HttpRequestContext) => {
  const saved = SAVED[str(ctx.query.saved)]
  return listPage(ctx, saved ? { saved } : {})
}
export async function check(ctx: HttpRequestContext): Promise<HttpResponse> {
  const vkn = str(ctx.body.vkn).trim()
  try {
    await ctx.commands.dispatch(RequestTaxpayerCheck, { vkn })
    return respond.redirect(`${ctx.url('taxpayers.index')}?vkn=${vkn}&saved=check`)
  } catch (error) {
    return listPage(ctx, { failure: formFailure(error) }, 422)
  }
}
export async function profile(ctx: HttpRequestContext): Promise<HttpResponse> {
  const vkn = ctx.params.vkn!
  try {
    await ctx.commands.dispatch(SetTaxpayerProfile, { vkn, profile: str(ctx.body.profile) as InvoiceProfileDto | '' })
    return respond.redirect(`${ctx.url('taxpayers.index')}?vkn=${vkn}&saved=profile`)
  } catch (error) {
    return listPage(ctx, { failure: formFailure(error) }, 422)
  }
}
