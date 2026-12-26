import type { HttpRegistry, ListDefinition, RecordDefinition, RouteAccess } from '@atlas/sdk'
import { GetPartner, GetPartnerGroup } from '../../contracts/index.ts'
import * as partners from './controllers/partners.controller.ts'
import * as children from './controllers/children.controller.ts'
import * as groups from './controllers/groups.controller.ts'
import * as credit from './controllers/credit.controller.ts'
import * as transfer from './controllers/transfer.controller.ts'
import * as lifecycle from './controllers/lifecycle.controller.ts'
import { workspace } from './controllers/workspace.controller.ts'
import * as settingsPage from './controllers/settings.controller.ts'
import { GetSegment } from '../../contracts/segment.ts'
import * as segment from './controllers/segment.controller.ts'
import * as consents from './controllers/consents.controller.ts'
import * as bulk from './controllers/bulk.controller.ts'
// atlas:imports

/** Görünüm seçici gösterilen listeler */
const LISTS: Readonly<Record<string, ListDefinition>> = {
  'partners.index': { mine: true },
  'partner-groups.index': {},
  'segments.index': { mine: true },
  // atlas:lists
}

/** Ortak yan paneli (Bilgi, Etkinlik, Ekler) gösterilen kayıt sayfaları */
const RECORDS: Readonly<Record<string, RecordDefinition>> = {
  'partners.show': { type: 'contacts.partner', read: GetPartner, edit: 'contacts.partner.update' },
  'partner-groups.show': { type: 'contacts.group', read: GetPartnerGroup, edit: 'contacts.settings.manage' },
  'segments.show': { type: 'contacts.segment', read: GetSegment, edit: 'contacts.settings.manage' },
  // atlas:records
}

/** Cariler ekranları: /contacts/... (Modül Kitapçığı contacts, "Ekranlar ve menü"). */
export function registerRoutes(http: HttpRegistry): void {
  const p = (permission: string): RouteAccess => ({ permission })
  const read = p('contacts.partner.read')
  const create = p('contacts.partner.create')
  const update = p('contacts.partner.update')
  const settings = p('contacts.settings.manage')
  const risk = p('contacts.partner.risk')
  const remove = p('contacts.partner.delete')
  const exporting = p('contacts.partner.export')
  const importing = p('contacts.partner.import')
  const merging = p('contacts.partner.merge')
  const anonymizing = p('contacts.partner.anonymize')
  type Method = 'GET' | 'POST'
  const routes: Array<[Method, string, string, RouteAccess, (typeof partners)['index']]> = [
    ['GET', '/workspace', 'workspace.index', read, workspace],
    ['GET', '/partners', 'partners.index', read, partners.index],
    ['GET', '/partners/export', 'partners.export', exporting, transfer.exportCsv],
    ['GET', '/partners/import', 'partners.import', importing, transfer.importForm],
    ['GET', '/partners/import/template', 'partners.import.template', importing, transfer.template],
    ['GET', '/customers', 'partners.customers', read, partners.customers],
    ['GET', '/suppliers', 'partners.suppliers', read, partners.suppliers],
    ['GET', '/prospects', 'partners.prospects', read, partners.prospects],
    ['GET', '/partners/new', 'partners.new', create, partners.create],
    ['POST', '/partners', 'partners.store', create, partners.store],
    ['GET', '/partners/:id', 'partners.show', read, partners.show],
    ['POST', '/partners/bulk', 'partners.bulk', update, bulk.update],
    ['POST', '/partners/:id', 'partners.update', update, partners.update],
    ['GET', '/partners/:id/delete', 'partners.delete', remove, (ctx) => partners.confirmDelete(ctx)],
    ['POST', '/partners/:id/delete', 'partners.destroy', remove, partners.destroy],
    ['GET', '/partners/:id/merge', 'partners.merge', merging, lifecycle.merge],
    ['POST', '/partners/:id/merge', 'partners.merge.store', merging, lifecycle.mergeStore],
    ['GET', '/partners/:id/anonymize', 'partners.anonymize', anonymizing, lifecycle.anonymize],
    ['POST', '/partners/:id/anonymize', 'partners.anonymize.store', anonymizing, lifecycle.anonymizeStore],
    ['POST', '/partners/:id/credit', 'partners.credit', risk, credit.credit],
    ['POST', '/partners/:id/risk', 'partners.risk', risk, credit.risk],
    ['GET', '/segments', 'segments.index', p('contacts.partner.read'), segment.index],
    ['GET', '/segments/new', 'segments.new', p('contacts.settings.manage'), segment.create],
    ['POST', '/segments', 'segments.store', p('contacts.settings.manage'), segment.store],
    ['GET', '/segments/:id', 'segments.show', p('contacts.partner.read'), segment.show],
    ['POST', '/segments/:id', 'segments.update', p('contacts.settings.manage'), segment.update],
    ['GET', '/segments/:id/delete', 'segments.delete', p('contacts.settings.manage'), segment.confirmDelete],
    ['POST', '/segments/:id/delete', 'segments.destroy', p('contacts.settings.manage'), segment.destroy],
    // atlas:routes
  ]
  for (const kind of ['addresses', 'people', 'bank-accounts'] as const) {
    const c = children.controllers(kind)
    routes.push(
      ['GET', `/partners/:id/${kind}/new`, `${kind}.new`, update, c.create],
      ['POST', `/partners/:id/${kind}`, `${kind}.store`, update, c.store],
      ['GET', `/partners/:id/${kind}/:childId`, `${kind}.show`, read, c.show],
      ['POST', `/partners/:id/${kind}/:childId`, `${kind}.update`, update, c.update],
      ['POST', `/partners/:id/${kind}/:childId/delete`, `${kind}.remove`, update, c.remove]
    )
  }
  routes.push(
    ['GET', '/groups', 'partner-groups.index', read, groups.index],
    ['GET', '/groups/new', 'partner-groups.new', settings, groups.create],
    ['POST', '/groups', 'partner-groups.store', settings, groups.store],
    ['GET', '/groups/:id', 'partner-groups.show', read, groups.show],
    ['POST', '/groups/:id', 'partner-groups.update', settings, groups.update],
    ['GET', '/consents', 'consents.index', read, consents.index],
    ['GET', '/consents/:id/document', 'consents.document', read, consents.document],
    ['GET', '/settings', 'settings.show', read, settingsPage.show],
    ['POST', '/settings', 'settings.update', settings, settingsPage.update]
  )
  // /partners/:id kalıbından önce bağlanmalı ("import" bir cari kimliği sanılmasın).
  http.route({
    method: 'POST',
    path: '/partners/import',
    name: 'partners.import.store',
    access: importing,
    uploads: true,
    handle: transfer.importStore,
  })
  http.route({
    method: 'POST',
    path: '/partners/:id/consents',
    name: 'partners.consents',
    access: update,
    uploads: true,
    handle: consents.store,
  })
  for (const [method, path, name, access, handle] of routes) http.route({ method, path, name, access, handle, record: RECORDS[name], list: LISTS[name] })
}
