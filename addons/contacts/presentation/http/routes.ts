import type { HttpRegistry, RouteAccess } from '@atlas/sdk'
import * as partners from './controllers/partners.controller.ts'
import * as children from './controllers/children.controller.ts'
import * as groups from './controllers/groups.controller.ts'
import * as credit from './controllers/credit.controller.ts'
import * as transfer from './controllers/transfer.controller.ts'
import * as lifecycle from './controllers/lifecycle.controller.ts'
import { workspace } from './controllers/workspace.controller.ts'
import * as settingsPage from './controllers/settings.controller.ts'

/** Cariler ekranları: /contacts/... (Modül Kitapçığı contacts, "Ekranlar ve menü"). */
export function registerRoutes(http: HttpRegistry): void {
  const read = { permission: 'contacts.partner.read' }
  const create = { permission: 'contacts.partner.create' }
  const update = { permission: 'contacts.partner.update' }
  const settings = { permission: 'contacts.settings.manage' }
  const risk = { permission: 'contacts.partner.risk' }
  const remove = { permission: 'contacts.partner.delete' }
  const exporting = { permission: 'contacts.partner.export' }
  const importing = { permission: 'contacts.partner.import' }
  const merging = { permission: 'contacts.partner.merge' }
  const anonymizing = { permission: 'contacts.partner.anonymize' }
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
    ['POST', '/partners/:id', 'partners.update', update, partners.update],
    ['GET', '/partners/:id/delete', 'partners.delete', remove, (ctx) => partners.confirmDelete(ctx)],
    ['POST', '/partners/:id/delete', 'partners.destroy', remove, partners.destroy],
    ['GET', '/partners/:id/merge', 'partners.merge', merging, lifecycle.merge],
    ['POST', '/partners/:id/merge', 'partners.merge.store', merging, lifecycle.mergeStore],
    ['GET', '/partners/:id/anonymize', 'partners.anonymize', anonymizing, lifecycle.anonymize],
    ['POST', '/partners/:id/anonymize', 'partners.anonymize.store', anonymizing, lifecycle.anonymizeStore],
    ['POST', '/partners/:id/credit', 'partners.credit', risk, credit.credit],
    ['POST', '/partners/:id/risk', 'partners.risk', risk, credit.risk],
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
  for (const [method, path, name, access, handle] of routes) http.route({ method, path, name, access, handle })
}
