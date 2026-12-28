import type { HttpRegistry, HttpRequestContext, HttpResponse, ListDefinition, RecordDefinition, RouteAccess } from '@atlas/sdk'
import { GetEDocument, GetInboxDocument } from '../../contracts/index.ts'
import * as workspace from './controllers/workspace.controller.ts'
import * as documents from './controllers/documents.controller.ts'
import * as inbox from './controllers/inbox.controller.ts'
import * as taxpayers from './controllers/taxpayers.controller.ts'
import * as series from './controllers/series.controller.ts'
import * as settings from './controllers/settings.controller.ts'
import * as provider from './controllers/provider.controller.ts'
import * as pending from './controllers/pending.controller.ts'
import * as period from './controllers/period.controller.ts'
import * as setup from './controllers/setup.controller.ts'
// atlas:imports

/** Görünüm seçici gösterilen listeler */
const LISTS: Readonly<Record<string, ListDefinition>> = {
  'efatura.index': { mine: true, open: true },
  'earsiv.index': { mine: true, open: true },
  'eirsaliye.index': { mine: true, open: true },
  'inbox-efatura.index': { open: true },
  'inbox-eirsaliye.index': { open: true },
  'taxpayers.index': {},
  'series.index': {},
  // atlas:lists
}

/** Ortak yan paneli (Bilgi, Etkinlik, Ekler) gösterilen kayıt sayfaları */
const RECORDS: Readonly<Record<string, RecordDefinition>> = {
  'efatura.show': { type: 'edocument.document', read: GetEDocument, edit: 'edocument.document.send', messages: { permission: 'edocument.document.write-message' } },
  'earsiv.show': { type: 'edocument.document', read: GetEDocument, edit: 'edocument.document.send', messages: { permission: 'edocument.document.write-message' } },
  'eirsaliye.show': { type: 'edocument.document', read: GetEDocument, edit: 'edocument.document.send', messages: { permission: 'edocument.document.write-message' } },
  'inbox-efatura.show': { type: 'edocument.inbox', read: GetInboxDocument, edit: 'edocument.inbox.convert' },
  'inbox-eirsaliye.show': { type: 'edocument.inbox', read: GetInboxDocument, edit: 'edocument.inbox.convert' },
  // atlas:records
}

/** e-Belge ekranları: /edocument/... (Modül Kitapçığı edocument, "Ekranlar ve menü"). */
export function registerRoutes(http: HttpRegistry): void {
  const p = (permission: string): RouteAccess => ({ permission })
  type Method = 'GET' | 'POST'
  type Handler = (ctx: HttpRequestContext) => Promise<HttpResponse>
  const routes: Array<[Method, string, string, RouteAccess, Handler]> = [
    ['GET', '/workspace', 'workspace.index', p('edocument.workspace.read'), workspace.index],
    ['GET', '/pending', 'pending.show', p('edocument.document.read'), pending.show],
    ['GET', '/period', 'period.show', p('edocument.document.read'), period.show],
    ['GET', '/setup', 'setup.show', p('edocument.settings.manage'), setup.show],
    ['GET', '/efatura', 'efatura.index', p('edocument.document.read'), documents.efatura],
    ['GET', '/earsiv', 'earsiv.index', p('edocument.document.read'), documents.earsiv],
    ['GET', '/eirsaliye', 'eirsaliye.index', p('edocument.document.read'), documents.eirsaliye],
    ['GET', '/eirsaliye/new', 'eirsaliye.new', p('edocument.document.send'), documents.newDespatch],
    ['POST', '/eirsaliye', 'eirsaliye.store', p('edocument.document.send'), documents.storeDespatch],
    ['POST', '/resend-pending', 'documents.resend-pending', p('edocument.document.resend'), documents.resendPending],
    // Kayıt, listesinin altındaki yolda açılır; menüde doğru öğe seçili kalır.
    ...(['efatura', 'earsiv', 'eirsaliye'] as const).flatMap((kind): Array<[Method, string, string, RouteAccess, Handler]> => [
      ['GET', `/${kind}/:id`, `${kind}.show`, p('edocument.document.read'), documents.show],
      ['GET', `/${kind}/:id/preview`, `${kind}.preview`, p('edocument.document.read'), documents.preview],
      ['GET', `/${kind}/:id/pdf`, `${kind}.pdf`, p('edocument.document.read'), documents.pdf],
      ['GET', `/${kind}/:id/xml`, `${kind}.xml`, p('edocument.document.read'), documents.xml],
      // Gönder, yeniden gönder, ret kararı, e-posta ve portal iptali; asıl yetki komutta denetlenir.
      ['POST', `/${kind}/:id/actions/:action`, `${kind}.act`, p('edocument.document.read'), documents.act],
    ]),
    ...(['efatura', 'eirsaliye'] as const).flatMap((kind): Array<[Method, string, string, RouteAccess, Handler]> => [
      ['GET', `/inbox-${kind}`, `inbox-${kind}.index`, p('edocument.inbox.read'), inbox.index(kind)],
      ['POST', `/inbox-${kind}/sync`, `inbox-${kind}.sync`, p('edocument.inbox.read'), inbox.sync(kind)],
      ['GET', `/inbox-${kind}/:id`, `inbox-${kind}.show`, p('edocument.inbox.read'), inbox.show],
      ['GET', `/inbox-${kind}/:id/preview`, `inbox-${kind}.preview`, p('edocument.inbox.read'), inbox.preview],
      ['GET', `/inbox-${kind}/:id/pdf`, `inbox-${kind}.pdf`, p('edocument.inbox.read'), inbox.pdf],
      ['GET', `/inbox-${kind}/:id/xml`, `inbox-${kind}.xml`, p('edocument.inbox.read'), inbox.xml],
      ['POST', `/inbox-${kind}/:id/respond`, `inbox-${kind}.respond`, p('edocument.inbox.respond'), inbox.answer],
      ['POST', `/inbox-${kind}/:id/convert`, `inbox-${kind}.convert`, p('edocument.inbox.convert'), inbox.convert],
      ['POST', `/inbox-${kind}/:id/ignore`, `inbox-${kind}.ignore`, p('edocument.inbox.convert'), inbox.ignore],
    ]),
    ['GET', '/taxpayers', 'taxpayers.index', p('edocument.taxpayer.query'), taxpayers.index],
    ['POST', '/taxpayers', 'taxpayers.check', p('edocument.taxpayer.query'), taxpayers.check],
    ['POST', '/taxpayers/:id/profile', 'taxpayers.profile', p('edocument.settings.manage'), taxpayers.profile],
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
