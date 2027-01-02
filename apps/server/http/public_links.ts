import type { HttpContext } from '@adonisjs/core/http'
import limiter from '@adonisjs/limiter/services/main'
import { NotFoundError, __ } from '@atlas/kernel'
import { ServicesTokens, type PublicLink } from '@atlas/core-services'
import type { RegisteredRoute } from '@atlas/core-runtime'
import { atlasApplication } from './atlas_state.ts'

/**
 * `publicLink` route'larının yolları (start/routes.ts doldurur). Bu istekler oturumu hiç kullanmaz; CSRF ile çalınacak yetki
 * olmadığı için denetim dışıdır (başka sitedeki HTML form da gönderebilir) ve yalnızca bunlar başka sitede çerçevede açılır.
 */
export const publicLinkRoutes = new Set<string>()
export const isPublicLinkRequest = (ctx: HttpContext): boolean => !!ctx.route && publicLinkRoutes.has(ctx.route.pattern)

/** Adresteki anahtarı kayda çevirir ve gönderimleri IP başına sınırlar; bilinmeyen anahtar 404'tür. */
export async function openPublicLink(ctx: HttpContext, route: RegisteredRoute, resourceType: string): Promise<PublicLink> {
  const atlas = atlasApplication()
  if (route.method !== 'GET')
    await limiter.use({ requests: atlas.config.publicLinkRateLimitPerMinute, duration: '1 minute' }).consume(`public_link_${ctx.request.ip()}`)
  const link = await atlas.container.resolve(ServicesTokens.PublicLinks).resolve(resourceType, String(ctx.params.token ?? ''))
  if (!link) throw new NotFoundError(__('Sayfa bulunamadı.'))
  const csp = String(ctx.response.getHeader('content-security-policy') ?? '')
  ctx.response.header('Content-Security-Policy', csp.replace("frame-ancestors 'none'", 'frame-ancestors *'))
  ctx.response.removeHeader('X-Frame-Options')
  // Adres gizli olmayan ama paylaşılması kişiye bağlı bir anahtardır: arama motoruna ve başka siteye taşınmaz.
  ctx.response.header('X-Robots-Tag', 'noindex')
  ctx.response.header('Referrer-Policy', 'no-referrer')
  // Nakliye şoför sayfası konumu sorar (ADR-0079); tarayıcı kişiden ayrıca izin ister. Kamera bu sayfalarda kapalıdır.
  ctx.response.header('Permissions-Policy', 'camera=(), microphone=(), geolocation=(self), payment=()')
  return link
}
