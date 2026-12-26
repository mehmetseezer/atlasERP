import type { HttpContext } from '@adonisjs/core/http'
import type { NextFn } from '@adonisjs/core/types/http'

/**
 * Turbo ile gönderilen form (PDF 14.2): başarılı kayıt 303 ile yönlendirir, hatalı form 422 ile kendini yeniden çizer.
 *
 * Yönlendirmeden sonuç sayfası çizen işlemler de vardır (içe aktarma sonucu, bir kez gösterilen değer). Turbo 200 ile gelen
 * böyle bir yanıtı göstermez ve kullanıcı hiçbir şey olmadığını sanır; sayfa bu yüzden 422 ile gönderilir. API ve düz form
 * istekleri etkilenmez. Dosya indiren form Turbo ile gönderilemez; `data-turbo="false"` taşır.
 */
export default class TurboFormMiddleware {
  async handle(ctx: HttpContext, next: NextFn) {
    const result: unknown = await next()
    const { request, response } = ctx
    if (request.method() !== 'POST' || request.header('turbo-frame')) return result
    if (!(request.header('accept') ?? '').includes('text/vnd.turbo-stream.html')) return result
    const type = String(response.getHeader('content-type') ?? '')
    const body: unknown = response.getBody()
    if (response.getStatus() === 200 && typeof body === 'string' && (!type || type.includes('text/html'))) response.status(422)
    return result
  }
}
