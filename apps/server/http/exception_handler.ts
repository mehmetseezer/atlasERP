import { ExceptionHandler, type HttpContext } from '@adonisjs/core/http'
import { ServiceUnavailableError, TooManyRequestsError, describeError, isAtlasError, __, translated } from '@atlas/kernel'
import { ServicesTokens } from '@atlas/core-services'
import { atlasApplication } from './atlas_state.ts'
import { LOCALE_COOKIE } from './middleware/request_context_middleware.ts'

interface PublicError {
  status: number
  code: string
  message: string
}

/** AdonisJS / paket hata kodlarının Atlas karşılıkları (PDF 8.4 ret kodları). */
const FRAMEWORK_ERRORS: Record<string, PublicError> = translated({
  E_BAD_CSRF_TOKEN: { status: 419, code: 'CSRF_TOKEN_INVALID', message: 'Oturum doğrulaması başarısız. Sayfayı yenileyip tekrar deneyin.' },
  E_TOO_MANY_REQUESTS: { status: 429, code: 'TOO_MANY_REQUESTS', message: 'Çok fazla istek gönderildi. Lütfen biraz sonra tekrar deneyin.' },
  E_REQUEST_ENTITY_TOO_LARGE: { status: 413, code: 'PAYLOAD_TOO_LARGE', message: 'İstek gövdesi izin verilen boyutu aşıyor.' },
  E_ROUTE_NOT_FOUND: { status: 404, code: 'NOT_FOUND', message: 'Aradığınız sayfa bulunamadı.' },
})

const GENERIC_CLIENT_ERROR: PublicError = translated({ status: 400, code: 'BAD_REQUEST', message: 'İstek işlenemedi.' })

/**
 * PDF 3.4 / 8.4: her hata sınıfı bir HTTP koduna eşlenir; istemciye iç
 * ayrıntı (stack, SQL, yol) sızmaz. Yanıt correlation id taşır; ayrıntı
 * yalnızca sunucu logunda bulunur.
 */
export default class HttpExceptionHandler extends ExceptionHandler {
  protected override debug = false

  /** Hata yanıtı da isteğin dilindedir; bağlam kurulmadan düşen istekte (istek sınırı) çerezdeki dil kullanılır. */
  override async handle(error: unknown, ctx: HttpContext) {
    const locales = atlasApplication().container.resolve(ServicesTokens.Locales)
    const locale = ctx.atlas?.locale ?? locales.supported(String(ctx.request.plainCookie(LOCALE_COOKIE) ?? '')) ?? locales.defaultLocale
    return locales.run(locale, () => this.#respond(error, ctx))
  }

  async #respond(error: unknown, ctx: HttpContext) {
    const publicError = toPublicError(error)
    const correlationId = ctx.atlas?.correlationId ?? ctx.request.id() ?? ''
    if (publicError.status === 429 && hasHeaders(error)) {
      for (const [name, value] of Object.entries(error.headers)) ctx.response.header(name, value)
    }
    if ((error instanceof ServiceUnavailableError || error instanceof TooManyRequestsError) && error.retryAfterSeconds !== undefined) {
      ctx.response.header('Retry-After', String(error.retryAfterSeconds))
    }
    ctx.response.status(publicError.status)
    const payload = { error: { code: publicError.code, message: publicError.message, correlationId } }
    const accept = ctx.request.header('accept') ?? ''
    if (accept.includes('application/json') || ctx.request.ajax()) return ctx.response.json(payload)
    try {
      return ctx.response.send(await ctx.view.render('pages/errors/status', { ...payload.error, status: publicError.status }))
    } catch {
      return ctx.response.send(`${publicError.status} ${publicError.message}`)
    }
  }

  override async report(error: unknown, ctx: HttpContext) {
    const publicError = toPublicError(error)
    if (publicError.status < 500) return
    try {
      atlasApplication().logger.error('HTTP isteği başarısız', {
        error,
        method: ctx.request.method(),
        url: ctx.request.url(),
        correlationId: ctx.atlas?.correlationId ?? ctx.request.id(),
      })
    } catch {
      await super.report(error, ctx)
    }
  }
}

function toPublicError(error: unknown): PublicError {
  if (isAtlasError(error)) {
    const described = describeError(error)
    return { status: described.httpStatus, code: described.code, message: described.message }
  }
  const code = (error as { code?: unknown })?.code
  if (typeof code === 'string' && FRAMEWORK_ERRORS[code]) return FRAMEWORK_ERRORS[code]
  const status = (error as { status?: unknown })?.status
  if (typeof status === 'number' && status >= 400 && status < 500) return { ...GENERIC_CLIENT_ERROR, status }
  return { status: 500, code: 'INTERNAL_ERROR', message: __('Beklenmeyen bir hata oluştu.') }
}

function hasHeaders(error: unknown): error is { headers: Record<string, string> } {
  return typeof (error as { headers?: unknown })?.headers === 'object' && (error as { headers?: unknown }).headers !== null
}
