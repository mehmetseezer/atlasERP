import app from '@adonisjs/core/services/app'
import { type HttpContext, ExceptionHandler } from '@adonisjs/core/http'
import type { StatusPageRange, StatusPageRenderer } from '@adonisjs/core/types/http'
import { SecurityError } from '../core/security/errors.ts'
import { TenantError } from '../core/tenancy/errors.ts'
import { LicenseError } from '../core/license/errors.ts'

export default class HttpExceptionHandler extends ExceptionHandler {
  /**
   * In debug mode, the exception handler will display verbose errors
   * with pretty printed stack traces.
   */
  protected debug = !app.inProduction

  /**
   * Status pages are used to display a custom HTML pages for certain error
   * codes. You might want to enable them in production only, but feel
   * free to enable them in development as well.
   */
  protected renderStatusPages = app.inProduction

  /**
   * Status pages is a collection of error code range and a callback
   * to return the HTML contents to send as a response.
   */
  protected statusPages: Record<StatusPageRange, StatusPageRenderer> = {
    '404': (error, { view }) => {
      return view.render('pages/errors/not_found', { error })
    },
    '500..599': (error, { view }) => {
      return view.render('pages/errors/server_error', { error })
    },
  }

  /**
   * The method is used for handling errors and returning
   * response to the client
   */
  async handle(error: unknown, ctx: HttpContext) {
    const wantsJson =
      ctx.request.accepts(['html', 'json']) === 'json' ||
      Boolean(ctx.request.header('accept')?.includes('application/json'))

    if (error instanceof SecurityError) {
      if (wantsJson) {
        return ctx.response.status(error.status).json({
          error: error.name,
          message: error.message,
        })
      }
      ctx.session?.flash('error', error.message)
      const html = await ctx.view.render('pages/errors/forbidden', {
        status: error.status,
        title: error.status === 401 ? 'Oturum Gerekli' : 'Bu Sayfaya Erişim Yetkiniz Yok',
        message: error.message,
        requestedPath: ctx.request.url(),
        user: (ctx.auth as any)?.user,
      })
      return ctx.response.status(error.status).send(html)
    }

    if (error instanceof TenantError || error instanceof LicenseError) {
      const status = error.status || 403
      if (wantsJson) {
        return ctx.response.status(status).json({
          error: error.code || error.name,
          message: error.message,
        })
      }
      ctx.session?.flash('error', error.message)
      const html = await ctx.view.render('pages/errors/forbidden', {
        status,
        title: 'Erişim Kısıtlandı',
        message: error.message,
        requestedPath: ctx.request.url(),
        user: (ctx.auth as any)?.user,
      })
      return ctx.response.status(status).send(html)
    }

    return super.handle(error, ctx)
  }

  /**
   * The method is used to report error to the logging service or
   * the a third party error monitoring service.
   *
   * @note You should not attempt to send a response from this method.
   */
  async report(error: unknown, ctx: HttpContext) {
    return super.report(error, ctx)
  }
}
