import type { HttpRegistry, HttpRequestContext, HttpResponse, RouteAccess } from '@atlas/sdk'
import * as workspace from './controllers/workspace.controller.ts'
import * as documents from './controllers/documents.controller.ts'
import * as taxpayers from './controllers/taxpayers.controller.ts'
import * as series from './controllers/series.controller.ts'
import * as settings from './controllers/settings.controller.ts'
import * as provider from './controllers/provider.controller.ts'
// atlas:imports

/** e-Belge ekranları: /edocument/... (Modül Kitapçığı edocument, "Ekranlar ve menü"). */
export function registerRoutes(http: HttpRegistry): void {
  const p = (permission: string): RouteAccess => ({ permission: `edocument.${permission}` })
  type Method = 'GET' | 'POST'
  type Handler = (ctx: HttpRequestContext) => Promise<HttpResponse>
  const routes: Array<[Method, string, string, RouteAccess, Handler]> = [
    ['GET', '/workspace', 'workspace.index', p('workspace.read'), workspace.index],
    ['GET', '/efatura', 'efatura.index', p('document.read'), documents.efatura],
    ['GET', '/earsiv', 'earsiv.index', p('document.read'), documents.earsiv],
    ['POST', '/resend-pending', 'documents.resend-pending', p('document.resend'), documents.resendPending],
    // Kayıt, listesinin altındaki yolda açılır; menüde doğru öğe seçili kalır.
    ...(['efatura', 'earsiv'] as const).flatMap((kind): Array<[Method, string, string, RouteAccess, Handler]> => [
      ['GET', `/${kind}/:id`, `${kind}.show`, p('document.read'), documents.show],
      ['GET', `/${kind}/:id/xml`, `${kind}.xml`, p('document.read'), documents.xml],
      // Gönder, yeniden gönder ve portal iptali; asıl yetki komutta denetlenir.
      ['POST', `/${kind}/:id/actions/:action`, `${kind}.act`, p('document.read'), documents.act],
    ]),
    ['GET', '/taxpayers', 'taxpayers.index', p('taxpayer.query'), taxpayers.index],
    ['POST', '/taxpayers', 'taxpayers.check', p('taxpayer.query'), taxpayers.check],
    ['POST', '/taxpayers/:vkn/profile', 'taxpayers.profile', p('settings.manage'), taxpayers.profile],
    ['GET', '/settings', 'settings.show', p('settings.manage'), settings.show],
    ['POST', '/settings', 'settings.update', p('settings.manage'), settings.update],
    ['GET', '/series', 'series.index', p('settings.manage'), series.index],
    ['POST', '/series', 'series.store', p('settings.manage'), series.store],
    ['POST', '/series/:id/default', 'series.default', p('settings.manage'), series.makeDefault],
    ['POST', '/series/:id/delete', 'series.destroy', p('settings.manage'), series.destroy],
    ['GET', '/provider', 'provider.show', p('provider.manage'), provider.show],
    ['POST', '/provider', 'provider.update', p('provider.manage'), provider.update],
    // atlas:routes
  ]
  for (const [method, path, name, access, handle] of routes) http.route({ method, path, name, access, handle })
}
