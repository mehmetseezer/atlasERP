/** e-Belge · Sorgu · Mükellef sorgula: e-Fatura kullanıcılığı ve alıcıya özel senaryo. */
import { NotFoundError, __, translated } from '@atlas/kernel'
import { respond, pageGrid, pageRequest, type HttpRequestContext, type HttpResponse } from '@atlas/sdk'
import {
  GetPartnerTaxId,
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
    ? { text: __('Sorgulanıyor'), variant: 'info' }
    : t.isEInvoiceUser
      ? { text: __('e-Fatura kullanıcısı'), variant: 'success' }
      : { text: __('Kullanıcı değil'), variant: 'neutral' }

/** Hızlı süzgecin alanları */
const FIELDS = translated([
  { value: 'vkn', label: 'VKN / TCKN' },
  { value: 'title', label: 'Unvan' },
])

async function listPage(
  ctx: HttpRequestContext,
  extra: { saved?: string; failure?: FormFailure },
  status?: number
): Promise<HttpResponse> {
  // Adreste numara değil kimlik durur: adresler tarayıcı geçmişine ve sunucu günlüklerine yazılır.
  const byId = str(ctx.query.id) || str(ctx.params.id)
  const grid = pageRequest(ctx.query, FIELDS)
  const partnerId = str(ctx.query.partner)
  const [page, canManage, found, partnerTaxId] = await Promise.all([
    ctx.queries.ask(PageTaxpayers, { grid }),
    ctx.can('edocument.settings.manage'),
    byId ? ctx.queries.ask(GetTaxpayer, { id: byId }) : null,
    partnerId ? ctx.queries.ask(GetPartnerTaxId, { partnerId }) : '',
  ])
  const vkn = str(ctx.body.vkn) || found?.vkn || partnerTaxId
  return respond.view(
    'edocument::taxpayers/index',
    {
      ...extra,
      vkn,
      found: found
        ? {
            id: found.id,
            vkn: found.vkn,
            badge: statusOf(found),
            pending: !found.checkedAt,
            aliases: found.aliases.join(', '),
            despatch: found.isDespatchUser === null ? __('Sorgulanmadı') : found.isDespatchUser ? __('Kullanıcı') : __('Kullanıcı değil'),
            since: dmy(found.efaturaSince),
            profile: found.profile,
            checkedAt: dateTime(found.checkedAt),
            action: ctx.url('taxpayers.profile', { id: found.id }),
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
        href: `${ctx.url('taxpayers.index')}?id=${t.id}`,
      })),
      links: { check: ctx.url('taxpayers.check'), index: ctx.url('taxpayers.index') },
    },
    status
  )
}

const SAVED: Record<string, string> = translated({
  check: 'Sorgu kuyruğa alındı; sonuç birkaç saniye içinde gelir.',
  profile: 'Alıcının senaryosu kaydedildi.',
})
export const index = (ctx: HttpRequestContext) => {
  const saved = SAVED[str(ctx.query.saved)]
  return listPage(ctx, saved ? { saved } : {})
}
export async function check(ctx: HttpRequestContext): Promise<HttpResponse> {
  try {
    const { id } = await ctx.commands.dispatch(RequestTaxpayerCheck, { vkn: str(ctx.body.vkn).trim() })
    return respond.redirect(`${ctx.url('taxpayers.index')}?id=${id}&saved=check`)
  } catch (error) {
    return listPage(ctx, { failure: formFailure(error) }, 422)
  }
}
export async function profile(ctx: HttpRequestContext): Promise<HttpResponse> {
  const id = ctx.params.id!
  try {
    const taxpayer = await ctx.queries.ask(GetTaxpayer, { id })
    if (!taxpayer) throw new NotFoundError(__('Mükellef bulunamadı.'))
    await ctx.commands.dispatch(SetTaxpayerProfile, { vkn: taxpayer.vkn, profile: str(ctx.body.profile) as InvoiceProfileDto | '' })
    return respond.redirect(`${ctx.url('taxpayers.index')}?id=${id}&saved=profile`)
  } catch (error) {
    return listPage(ctx, { failure: formFailure(error) }, 422)
  }
}
