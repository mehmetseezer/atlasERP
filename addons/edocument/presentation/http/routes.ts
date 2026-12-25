import type { HttpRegistry, HttpRequestContext, HttpResponse, ListDefinition, RecordDefinition, RouteAccess } from '@atlas/sdk'
import { GetEDocument } from '../../contracts/index.ts'
import * as workspace from './controllers/workspace.controller.ts'
import * as documents from './controllers/documents.controller.ts'
import * as taxpayers from './controllers/taxpayers.controller.ts'
import * as series from './controllers/series.controller.ts'
import * as settings from './controllers/settings.controller.ts'
import * as provider from './controllers/provider.controller.ts'
// atlas:imports

/** Görünüm seçici gösterilen listeler */
const LISTS: Readonly<Record<string, ListDefinition>> = {
  'efatura.index': { mine: true, open: true },
  'earsiv.index': { mine: true, open: true },
  'taxpayers.index': {},
  'series.index': {},
  // atlas:lists
}

/** Ortak yan paneli (Bilgi, Etkinlik, Ekler) gösterilen kayıt sayfaları */
const RECORDS: Readonly<Record<string, RecordDefinition>> = {
  'efatura.show': { type: 'edocument.document', read: GetEDocument, edit: 'edocument.document.send' },
  'earsiv.show': { type: 'edocument.document', read: GetEDocument, edit: 'edocument.document.send' },
  // atlas:records
}

/** e-Belge ekranları: /edocument/... (Modül Kitapçığı edocument, "Ekranlar ve menü"). */
export function registerRoutes(http: HttpRegistry): void {
  const p = (permission: string): RouteAccess => ({ permission })
  type Method = 'GET' | 'POST'
  type Handler = (ctx: HttpRequestContext) => Promise<HttpResponse>
  const routes: Array<[Method, string, string, RouteAccess, Handler]> = [
    ['GET', '/workspace', 'workspace.index', p('edocument.workspace.read'), workspace.index],
    ['GET', '/efatura', 'efatura.index', p('edocument.document.read'), documents.efatura],
    ['GET', '/earsiv', 'earsiv.index', p('edocument.document.read'), documents.earsiv],
    ['POST', '/resend-pending', 'documents.resend-pending', p('edocument.document.resend'), documents.resendPending],
    // Kayıt, listesinin altındaki yolda açılır; menüde doğru öğe seçili kalır.
    ...(['efatura', 'earsiv'] as const).flatMap((kind): Array<[Method, string, string, RouteAccess, Handler]> => [
      ['GET', `/${kind}/:id`, `${kind}.show`, p('edocument.document.read'), documents.show],
      ['GET', `/${kind}/:id/xml`, `${kind}.xml`, p('edocument.document.read'), documents.xml],
      // Gönder, yeniden gönder ve portal iptali; asıl yetki komutta denetlenir.
      ['POST', `/${kind}/:id/actions/:action`, `${kind}.act`, p('edocument.document.read'), documents.act],
    ]),
    ['GET', '/taxpayers', 'taxpayers.index', p('edocument.taxpayer.query'), taxpayers.index],
    ['POST', '/taxpayers', 'taxpayers.check', p('edocument.taxpayer.query'), taxpayers.check],
    ['POST', '/taxpayers/:vkn/profile', 'taxpayers.profile', p('edocument.settings.manage'), taxpayers.profile],
    ['GET', '/settings', 'settings.show', p('edocument.settings.manage'), settings.show],
    ['POST', '/settings', 'settings.update', p('edocument.settings.manage'), settings.update],
    ['GET', '/series', 'series.index', p('edocument.settings.manage'), series.index],
    ['POST', '/series', 'series.store', p('edocument.settings.manage'), series.store],
    ['POST', '/series/:id/default', 'series.default', p('edocument.settings.manage'), series.makeDefault],
    ['POST', '/series/:id/delete', 'series.destroy', p('edocument.settings.manage'), series.destroy],
    ['GET', '/provider', 'provider.show', p('edocument.provider.manage'), provider.show],
    ['POST', '/provider', 'provider.update', p('edocument.provider.manage'), provider.update],
    ['POST', '/provider/test', 'provider.test', p('edocument.provider.manage'), provider.test],
    // atlas:routes
  ]
  for (const [method, path, name, access, handle] of routes) http.route({ method, path, name, access, handle, record: RECORDS[name], list: LISTS[name] })
}
