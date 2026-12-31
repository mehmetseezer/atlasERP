import type { HttpRegistry, ListDefinition, RecordDefinition } from '@atlas/sdk'
import { GetApprovalRequest, GetApprovalRule, GetCompany, GetCustomField, GetPaymentTerm, GetRole, GetTax, GetTaxOffice, GetUser } from '../../contracts/index.ts'
import * as access from './controllers/access.controller.ts'
import * as users from './controllers/users.controller.ts'
import { roleControllers, type PermissionCatalog } from './controllers/roles.controller.ts'
import * as companies from './controllers/companies.controller.ts'
import * as master from './controllers/master-data.controller.ts'
import * as finance from './controllers/finance.controller.ts'
import * as customFields from './controllers/custom-fields.controller.ts'
import * as system from './controllers/system.controller.ts'
import * as approval from './controllers/approval.controller.ts'
import * as delegation from './controllers/delegation.controller.ts'
import * as ws from './controllers/workspace.controller.ts'

/** Görünüm seçici gösterilen listeler */
const LISTS: Readonly<Record<string, ListDefinition>> = {
  'users.index': {},
  'roles.index': {},
  'companies.index': {},
  'tax-offices.index': {},
  'banks.index': {},
  'uoms.index': {},
  'currencies.index': {},
  'currency-rates.index': {},
  'taxes.index': {},
  'payment-terms.index': {},
  'incoterms.index': {},
  'sequences.index': {},
  'custom-fields.index': {},
  'approvals.index': {},
  'delegations.index': {},
  'approval-rules.index': {},
  // atlas:lists
}

/** Ortak yan paneli (Bilgi, Etkinlik, Ekler) gösterilen kayıt sayfaları */
const RECORDS: Readonly<Record<string, RecordDefinition>> = {
  'users.show': { type: 'user', read: GetUser, edit: 'base.user.manage' },
  'roles.show': { type: 'role', read: GetRole, edit: 'base.role.manage' },
  'companies.show': { type: 'company', read: GetCompany, edit: 'base.company.manage' },
  'tax-offices.show': { type: 'tax-office', read: GetTaxOffice, edit: 'base.master-data.manage' },
  'taxes.show': { type: 'tax', read: GetTax, edit: 'base.tax.manage' },
  'payment-terms.show': { type: 'payment-term', read: GetPaymentTerm, edit: 'base.master-data.manage' },
  'approvals.show': { type: 'approval-request', read: GetApprovalRequest, edit: 'base.approval.read' },
  'approval-rules.show': { type: 'approval-rule', read: GetApprovalRule, edit: 'base.approval-rule.manage' },
  'custom-fields.show': { type: 'custom-field', read: GetCustomField, edit: 'base.custom-field.manage' },
  // atlas:records
}

/** Sistem yönetimi ekranları: /base/... (PDF Base "Ekranlar ve menü"). */
export function registerRoutes(http: HttpRegistry, catalog: PermissionCatalog): void {
  const roles = roleControllers(catalog)
  const userRead = { permission: 'base.user.read' }
  const userManage = { permission: 'base.user.manage' }
  http.route({
    method: 'GET',
    path: '/users',
    name: 'users.index',
    list: LISTS['users.index'],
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
    record: RECORDS['users.show'],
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
    list: LISTS['roles.index'],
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
    method: 'POST',
    path: '/roles/templates',
    name: 'roles.templates',
    access: { permission: 'base.role.manage' },
    handle: roles.addTemplates,
  })
  http.route({
    method: 'GET',
    path: '/roles/:id',
    name: 'roles.show',
    record: RECORDS['roles.show'],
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
  http.route({
    method: 'POST',
    path: '/roles/:id/complete',
    name: 'roles.complete',
    access: roleManage,
    handle: roles.complete,
  })

  const accessManage = { permission: 'base.access.manage' }
  http.route({ method: 'GET', path: '/access', name: 'access.index', access: accessManage, handle: access.index })
  http.route({ method: 'GET', path: '/access/:id', name: 'access.show', access: accessManage, handle: access.show })
  http.route({ method: 'POST', path: '/access/:id', name: 'access.update', access: accessManage, handle: access.update })
  http.route({
    method: 'POST',
    path: '/access/:id/delegation',
    name: 'access.delegation',
    access: accessManage,
    handle: access.delegation,
  })

  const companyRead = { permission: 'base.company.read' }
  const companyManage = { permission: 'base.company.manage' }
  http.route({
    method: 'GET',
    path: '/companies',
    name: 'companies.index',
    list: LISTS['companies.index'],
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
    record: RECORDS['companies.show'],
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
  http.route({
    method: 'POST',
    path: '/companies/:id/logo',
    name: 'companies.logo.store',
    access: companyManage,
    uploads: 'print-images',
    handle: companies.storeLogo,
  })
  http.route({
    method: 'POST',
    path: '/companies/:id/logo/remove',
    name: 'companies.logo.remove',
    access: companyManage,
    handle: companies.removeLogo,
  })
  http.route({
    method: 'GET',
    path: '/company-logo',
    name: 'companies.logo',
    access: companyRead,
    handle: companies.logo,
  })

  registerMasterDataRoutes(http)
  registerFinanceRoutes(http)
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
  for (const [method, path, name, access, handle] of routes) http.route({ method, path, name, access, handle, record: RECORDS[name], list: LISTS[name] })
}

/** Finansal ana veri ekranları: para birimleri, döviz kurları, vergiler, ödeme ve teslim koşulları. */
function registerFinanceRoutes(http: HttpRegistry): void {
  const currencyRead = { permission: 'base.currency.read' }
  const currencyManage = { permission: 'base.currency.manage' }
  const taxRead = { permission: 'base.tax.read' }
  const taxManage = { permission: 'base.tax.manage' }
  const read = { permission: 'base.master-data.read' }
  const manage = { permission: 'base.master-data.manage' }
  const routes: Array<
    [method: 'GET' | 'POST', path: string, name: string, access: typeof read, handle: typeof finance.currencies]
  > = [
    ['GET', '/currencies', 'currencies.index', currencyRead, finance.currencies],
    ['GET', '/currencies/:code', 'currencies.show', currencyRead, finance.currencyShow],
    ['POST', '/currencies/:code', 'currencies.update', currencyManage, finance.currencyUpdate],
    ['GET', '/currency-rates', 'currency-rates.index', currencyRead, finance.rates],
    ['POST', '/currency-rates/import', 'currency-rates.import', currencyManage, finance.ratesImport],
    ['POST', '/currency-rates/manual', 'currency-rates.manual', currencyManage, finance.ratesManual],
    ['POST', '/currency-rates/remove', 'currency-rates.remove', currencyManage, finance.ratesRemove],
    ['GET', '/taxes', 'taxes.index', taxRead, finance.taxes],
    ['GET', '/taxes/new', 'taxes.new', taxManage, finance.taxCreate],
    ['POST', '/taxes', 'taxes.store', taxManage, finance.taxStore],
    ['POST', '/taxes/withholding-limit', 'taxes.withholding-limit', taxManage, finance.withholdingLimitSet],
    ['GET', '/taxes/:id', 'taxes.show', taxRead, finance.taxShow],
    ['POST', '/taxes/:id', 'taxes.update', taxManage, finance.taxUpdate],
    ['POST', '/taxes/:id/rate', 'taxes.rate', taxManage, finance.taxRate],
    ['GET', '/payment-terms', 'payment-terms.index', read, finance.paymentTerms],
    ['GET', '/payment-terms/new', 'payment-terms.new', manage, finance.paymentTermCreate],
    ['POST', '/payment-terms', 'payment-terms.store', manage, finance.paymentTermStore],
    ['GET', '/payment-terms/:id', 'payment-terms.show', read, finance.paymentTermShow],
    ['POST', '/payment-terms/:id', 'payment-terms.update', manage, finance.paymentTermUpdate],
    ['GET', '/incoterms', 'incoterms.index', read, finance.incoterms],
  ]
  for (const [method, path, name, access, handle] of routes) http.route({ method, path, name, access, handle, record: RECORDS[name], list: LISTS[name] })

  // Kurulum: numara serileri, şirket ayarları, modüller, denetim kaydı
  const sequenceManage = { permission: 'base.sequence.manage' }
  const settingsManage = { permission: 'base.settings.manage' }
  http.route({
    method: 'GET',
    path: '/sequences',
    name: 'sequences.index',
    list: LISTS['sequences.index'],
    access: sequenceManage,
    handle: system.sequences,
  })
  http.route({
    method: 'GET',
    path: '/sequences/:code',
    name: 'sequences.show',
    access: sequenceManage,
    handle: system.sequenceShow,
  })
  http.route({
    method: 'POST',
    path: '/sequences/:code',
    name: 'sequences.update',
    access: sequenceManage,
    handle: system.sequenceUpdate,
  })
  http.route({
    method: 'GET',
    path: '/settings',
    name: 'settings.index',
    access: settingsManage,
    handle: system.settings,
  })
  http.route({
    method: 'POST',
    path: '/settings',
    name: 'settings.update',
    access: settingsManage,
    handle: system.settingsUpdate,
  })
  http.route({ method: 'GET', path: '/modules', name: 'modules.index', access: settingsManage, handle: system.modules })
  const moduleManage = { permission: 'base.module.manage' }
  http.route({ method: 'POST', path: '/modules/restart', name: 'modules.restart', access: moduleManage, handle: system.restart })
  http.route({ method: 'GET', path: '/modules/restarting', name: 'modules.restarting', access: settingsManage, handle: system.restarting })
  http.route({ method: 'GET', path: '/modules/restart-status', name: 'modules.restart-status', access: settingsManage, handle: system.restartStatus })
  http.route({ method: 'POST', path: '/modules/:id/toggle', name: 'modules.toggle', access: moduleManage, handle: system.moduleToggle })
  const fieldManage = { permission: 'base.custom-field.manage' }
  http.route({
    method: 'GET',
    path: '/custom-fields',
    name: 'custom-fields.index',
    list: LISTS['custom-fields.index'],
    access: fieldManage,
    handle: customFields.index,
  })
  http.route({
    method: 'GET',
    path: '/custom-fields/new',
    name: 'custom-fields.create',
    access: fieldManage,
    handle: customFields.create,
  })
  http.route({
    method: 'POST',
    path: '/custom-fields',
    name: 'custom-fields.store',
    access: fieldManage,
    handle: customFields.store,
  })
  http.route({
    method: 'GET',
    path: '/custom-fields/:id',
    name: 'custom-fields.show',
    record: RECORDS['custom-fields.show'],
    access: fieldManage,
    handle: customFields.show,
  })
  http.route({
    method: 'POST',
    path: '/custom-fields/:id',
    name: 'custom-fields.update',
    access: fieldManage,
    handle: customFields.update,
  })
  http.route({
    method: 'GET',
    path: '/audit',
    name: 'audit.index',
    access: { permission: 'base.audit.read' },
    handle: system.audit,
  })

  // Onay: talepler ve kurallar
  const approvalRead = { permission: 'base.approval.read' }
  const ruleManage = { permission: 'base.approval-rule.manage' }
  http.route({
    method: 'GET',
    path: '/approvals',
    name: 'approvals.index',
    list: LISTS['approvals.index'],
    access: approvalRead,
    handle: approval.requests,
  })
  http.route({
    method: 'GET',
    path: '/approvals/:id',
    name: 'approvals.show',
    record: RECORDS['approvals.show'],
    access: approvalRead,
    handle: approval.requestShow,
  })
  http.route({
    method: 'POST',
    path: '/approvals/:id/approve',
    name: 'approvals.approve',
    access: approvalRead,
    handle: approval.requestApprove,
  })
  http.route({
    method: 'POST',
    path: '/approvals/:id/reject',
    name: 'approvals.reject',
    access: approvalRead,
    handle: approval.requestReject,
  })
  http.route({
    method: 'POST',
    path: '/approvals/:id/withdraw',
    name: 'approvals.withdraw',
    access: approvalRead,
    handle: approval.requestWithdraw,
  })
  http.route({
    method: 'GET',
    path: '/delegations',
    name: 'delegations.index',
    list: LISTS['delegations.index'],
    access: approvalRead,
    handle: delegation.index,
  })
  http.route({
    method: 'POST',
    path: '/delegations',
    name: 'delegations.store',
    access: approvalRead,
    handle: delegation.store,
  })
  http.route({
    method: 'POST',
    path: '/delegations/:id/revoke',
    name: 'delegations.revoke',
    access: approvalRead,
    handle: delegation.revoke,
  })
  http.route({
    method: 'GET',
    path: '/approval-rules',
    name: 'approval-rules.index',
    list: LISTS['approval-rules.index'],
    access: ruleManage,
    handle: approval.rules,
  })
  http.route({
    method: 'GET',
    path: '/approval-rules/new',
    name: 'approval-rules.create',
    access: ruleManage,
    handle: approval.ruleCreate,
  })
  http.route({
    method: 'POST',
    path: '/approval-rules',
    name: 'approval-rules.store',
    access: ruleManage,
    handle: approval.ruleStore,
  })
  http.route({
    method: 'GET',
    path: '/approval-rules/:id',
    name: 'approval-rules.show',
    record: RECORDS['approval-rules.show'],
    access: ruleManage,
    handle: approval.ruleShow,
  })
  http.route({
    method: 'POST',
    path: '/approval-rules/:id',
    name: 'approval-rules.update',
    access: ruleManage,
    handle: approval.ruleUpdate,
  })
  http.route({
    method: 'GET',
    path: '/workspace',
    name: 'workspace.index',
    access: { permission: 'base.company.read' },
    handle: ws.workspace,
  })
}
