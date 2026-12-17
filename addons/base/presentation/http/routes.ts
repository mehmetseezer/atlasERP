import type { HttpRegistry } from '@atlas/sdk'
import * as users from './controllers/users.controller.ts'
import { roleControllers, type PermissionCatalog } from './controllers/roles.controller.ts'
import * as companies from './controllers/companies.controller.ts'
import * as master from './controllers/master-data.controller.ts'

/** Sistem yönetimi ekranları: /base/... (PDF Base "Ekranlar ve menü"). */
export function registerRoutes(http: HttpRegistry, catalog: PermissionCatalog): void {
  const roles = roleControllers(catalog)
  const userRead = { permission: 'base.user.read' }
  const userManage = { permission: 'base.user.manage' }
  http.route({
    method: 'GET',
    path: '/users',
    name: 'users.index',
    access: userRead,
    handle: users.index,
  })
  http.route({
    method: 'GET',
    path: '/users/new',
    name: 'users.new',
    access: userManage,
    handle: users.create,
  })
  http.route({
    method: 'POST',
    path: '/users',
    name: 'users.store',
    access: userManage,
    handle: users.store,
  })
  http.route({
    method: 'GET',
    path: '/users/:id',
    name: 'users.show',
    access: userRead,
    handle: users.show,
  })
  http.route({
    method: 'POST',
    path: '/users/:id',
    name: 'users.update',
    access: userManage,
    handle: users.update,
  })
  http.route({
    method: 'POST',
    path: '/users/:id/password',
    name: 'users.password',
    access: userManage,
    handle: users.password,
  })

  const roleRead = { permission: 'base.role.read' }
  const roleManage = { permission: 'base.role.manage' }
  http.route({
    method: 'GET',
    path: '/roles',
    name: 'roles.index',
    access: roleRead,
    handle: roles.index,
  })
  http.route({
    method: 'GET',
    path: '/roles/new',
    name: 'roles.new',
    access: roleManage,
    handle: roles.create,
  })
  http.route({
    method: 'POST',
    path: '/roles',
    name: 'roles.store',
    access: roleManage,
    handle: roles.store,
  })
  http.route({
    method: 'GET',
    path: '/roles/:id',
    name: 'roles.show',
    access: roleRead,
    handle: roles.show,
  })
  http.route({
    method: 'POST',
    path: '/roles/:id',
    name: 'roles.update',
    access: roleManage,
    handle: roles.update,
  })

  const companyRead = { permission: 'base.company.read' }
  const companyManage = { permission: 'base.company.manage' }
  http.route({
    method: 'GET',
    path: '/companies',
    name: 'companies.index',
    access: companyRead,
    handle: companies.index,
  })
  http.route({
    method: 'GET',
    path: '/companies/new',
    name: 'companies.new',
    access: companyManage,
    handle: companies.create,
  })
  http.route({
    method: 'POST',
    path: '/companies',
    name: 'companies.store',
    access: companyManage,
    handle: companies.store,
  })
  http.route({
    method: 'GET',
    path: '/companies/:id',
    name: 'companies.show',
    access: companyRead,
    handle: companies.show,
  })
  http.route({
    method: 'POST',
    path: '/companies/:id',
    name: 'companies.update',
    access: companyManage,
    handle: companies.update,
  })

  registerMasterDataRoutes(http)
}

/** Genel ana veri ekranları: ülkeler ve iller, vergi daireleri, bankalar, ölçü birimleri. */
function registerMasterDataRoutes(http: HttpRegistry): void {
  const read = { permission: 'base.master-data.read' }
  const manage = { permission: 'base.master-data.manage' }
  const routes: Array<
    [method: 'GET' | 'POST', path: string, name: string, access: typeof read, handle: typeof master.geo]
  > = [
    ['GET', '/geo', 'geo.index', read, master.geo],
    ['GET', '/geo/cities/:code', 'geo.city', read, master.city],
    ['GET', '/tax-offices', 'tax-offices.index', read, master.taxOffices],
    ['GET', '/tax-offices/new', 'tax-offices.new', manage, master.taxOfficeCreate],
    ['POST', '/tax-offices', 'tax-offices.store', manage, master.taxOfficeStore],
    ['GET', '/tax-offices/:id', 'tax-offices.show', read, master.taxOfficeShow],
    ['POST', '/tax-offices/:id', 'tax-offices.update', manage, master.taxOfficeUpdate],
    ['GET', '/banks', 'banks.index', read, master.banks],
    ['GET', '/banks/new', 'banks.new', manage, master.bankCreate],
    ['POST', '/banks', 'banks.store', manage, master.bankStore],
    ['GET', '/banks/:id', 'banks.show', read, master.bankShow],
    ['POST', '/banks/:id', 'banks.update', manage, master.bankUpdate],
    ['GET', '/uoms', 'uoms.index', read, master.uoms],
    ['GET', '/uoms/new', 'uoms.new', manage, master.uomCreate],
    ['POST', '/uoms', 'uoms.store', manage, master.uomStore],
    ['GET', '/uoms/:code', 'uoms.show', read, master.uomShow],
    ['POST', '/uoms/:code', 'uoms.update', manage, master.uomUpdate],
  ]
  for (const [method, path, name, access, handle] of routes) http.route({ method, path, name, access, handle })
}
